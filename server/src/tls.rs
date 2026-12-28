//! Secrets. QUIC starts with a TLS handshake, which takes several kB, and then
//! hardly needs TLS again: only for new keys, after millions of packets. So a
//! line keeps the secrets those come from and lets the handshake go.
//!
//! Its packets are sealed with ChaCha20-Poly1305. AES would keep about half a
//! kB of tables for each of a line's keys. This keeps 32 bytes.

use quinn_proto::crypto::rustls::QuicServerConfig;
use quinn_proto::crypto::{ExportKeyingMaterialError, HeaderKey, KeyPair, Keys, PacketKey, ServerConfig, Session, UnsupportedVersion};
use quinn_proto::transport_parameters::TransportParameters;
use quinn_proto::{ConnectionId, Side, TransportError, TransportErrorCode};
use ring::aead;
use rustls::crypto::cipher::{AeadKey, Iv, Nonce};
use rustls::crypto::{ring as usual, CipherSuiteCommon, CryptoProvider};
use rustls::quic::{self, KeyChange, Secrets, ServerConnection, Space, Tag, Version};
use rustls::{Error, SupportedCipherSuite, Tls13CipherSuite};
use std::any::Any;
use std::io::Cursor;
use std::sync::{Arc, OnceLock};

/// The version of QUIC that browsers speak.
pub const QUIC: u32 = 1;

// ---- The handshake
pub struct Server {
    tls: Arc<rustls::ServerConfig>,
    /// Knows how the first packets of all are sealed.
    first: QuicServerConfig,
}
impl Server {
    pub fn new(mut tls: rustls::ServerConfig) -> Result<Self, Box<dyn std::error::Error>> {
        tls.alpn_protocols = vec![b"h3".to_vec()];
        // Nothing to remember about a line that has gone.
        tls.send_tls13_tickets = 0;
        tls.session_storage = Arc::new(rustls::server::NoServerSessionStorage {});
        // Every browser knows both suites. The small one is ours to choose.
        tls.ignore_client_order = true;
        let tls = Arc::new(tls);
        Ok(Self { first: QuicServerConfig::try_from(tls.clone())?, tls })
    }
}
impl ServerConfig for Server {
    fn initial_keys(&self, version: u32, to: &ConnectionId) -> Result<Keys, UnsupportedVersion> {
        self.first.initial_keys(version, to)
    }
    fn retry_tag(&self, version: u32, to: &ConnectionId, packet: &[u8]) -> [u8; 16] {
        self.first.retry_tag(version, to, packet)
    }
    fn start_session(self: Arc<Self>, _version: u32, about: &TransportParameters) -> Box<dyn Session> {
        let mut ours = Vec::new();
        about.write(&mut ours);
        let talk = ServerConnection::new(self.tls.clone(), Version::V1, ours).expect("TLS 1.3 with suites for QUIC");
        Box::new(Secure { server: self, talk: Some(Box::new(talk)), space: Space::Initial, later: None })
    }
}

struct Secure {
    server: Arc<Server>,
    /// Gone once both sides are done with it.
    talk: Option<Box<ServerConnection>>,
    /// How far the talk has come. QUIC only passes on what belongs there.
    space: Space,
    /// What the keys after the present ones are made from.
    later: Option<Secrets>,
}
impl Session for Secure {
    fn read_handshake(&mut self, bytes: &[u8]) -> Result<bool, TransportError> {
        let no = |code, reason: String| TransportError { code, frame: None, reason };
        let Some(talk) = &mut self.talk else { return Err(no(TransportErrorCode::PROTOCOL_VIOLATION, "the handshake is over".into())) };
        if let Err(why) = talk.read_hs_in_space(bytes, self.space) {
            let code = talk.alert().map_or(TransportErrorCode::PROTOCOL_VIOLATION, |alert| TransportErrorCode::crypto(alert.into()));
            return Err(no(code, why.to_string()));
        }
        Ok(false)
    }
    fn write_handshake(&mut self, bytes: &mut Vec<u8>) -> Option<Keys> {
        let (talk, before) = (self.talk.as_mut()?, bytes.len());
        let keys = match talk.write_hs(bytes) {
            Some(KeyChange::Handshake { keys }) => {
                self.space = Space::Handshake;
                keys
            }
            Some(KeyChange::OneRtt { keys, next }) => {
                self.later = Some(next);
                keys
            }
            None => {
                if bytes.len() == before && !talk.is_handshaking() {
                    self.talk = None;
                }
                return None;
            }
        };
        Some(Keys {
            header: KeyPair { local: Box::new(keys.local.header), remote: Box::new(keys.remote.header) },
            packet: KeyPair { local: Box::new(keys.local.packet), remote: Box::new(keys.remote.packet) },
        })
    }
    fn next_1rtt_keys(&mut self) -> Option<KeyPair<Box<dyn PacketKey>>> {
        let keys = self.later.as_mut()?.next_packet_keys();
        Some(KeyPair { local: Box::new(keys.local), remote: Box::new(keys.remote) })
    }
    fn is_handshaking(&self) -> bool {
        self.talk.as_ref().is_some_and(|talk| talk.is_handshaking())
    }
    /// Asked for once, when the browser has introduced itself.
    fn transport_parameters(&self) -> Result<Option<TransportParameters>, TransportError> {
        let Some(theirs) = self.talk.as_ref().and_then(|talk| talk.quic_transport_parameters()) else { return Ok(None) };
        Ok(Some(TransportParameters::read(Side::Server, &mut Cursor::new(theirs))?))
    }

    // Only a caller has any use for these, or somebody who wants to know more
    // about a line than the rooms do.
    fn initial_keys(&self, to: &ConnectionId, _: Side) -> Keys {
        self.server.first.initial_keys(QUIC, to).unwrap_or_else(|_| unreachable!("a version that we speak"))
    }
    fn is_valid_retry(&self, _: &ConnectionId, _: &[u8], _: &[u8]) -> bool {
        false
    }
    fn handshake_data(&self) -> Option<Box<dyn Any>> {
        None
    }
    fn peer_identity(&self) -> Option<Box<dyn Any>> {
        None
    }
    fn early_crypto(&self) -> Option<(Box<dyn HeaderKey>, Box<dyn PacketKey>)> {
        None
    }
    fn early_data_accepted(&self) -> Option<bool> {
        None
    }
    fn export_keying_material(&self, _: &mut [u8], _: &[u8], _: &[u8]) -> Result<(), ExportKeyingMaterialError> {
        Err(ExportKeyingMaterialError)
    }
}

// ---- The keys
/// What the server and the pretend players have in common. The other default
/// provider knows more kinds of keys and keeps far more per line.
#[allow(deprecated)]
pub fn provider() -> Arc<CryptoProvider> {
    static SMALL: OnceLock<Tls13CipherSuite> = OnceLock::new();
    let small = SMALL.get_or_init(|| {
        let SupportedCipherSuite::Tls13(suite) = usual::cipher_suite::TLS13_CHACHA20_POLY1305_SHA256;
        let CipherSuiteCommon { suite: name, hash_provider, confidentiality_limit } = suite.common;
        Tls13CipherSuite {
            common: CipherSuiteCommon { suite: name, hash_provider, confidentiality_limit },
            hkdf_provider: suite.hkdf_provider, aead_alg: suite.aead_alg, quic: Some(&Small),
        }
    });
    // QUIC seals its first packets with the second suite, whatever comes after.
    let suites = vec![SupportedCipherSuite::Tls13(small), usual::cipher_suite::TLS13_AES_128_GCM_SHA256];
    Arc::new(CryptoProvider { cipher_suites: suites, ..usual::default_provider() })
}

/// Keeps a key as its bytes and sets it up for each packet, which for this
/// cipher is no work. Ring does the sealing.
struct Small;
struct Sealer {
    key: AeadKey,
    iv: Iv,
}
struct Masker(AeadKey);

impl quic::Algorithm for Small {
    fn packet_key(&self, key: AeadKey, iv: Iv) -> Box<dyn quic::PacketKey> {
        Box::new(Sealer { key, iv })
    }
    fn header_protection_key(&self, key: AeadKey) -> Box<dyn quic::HeaderProtectionKey> {
        Box::new(Masker(key))
    }
    fn aead_key_len(&self) -> usize {
        aead::CHACHA20_POLY1305.key_len()
    }
}
impl Sealer {
    fn ready(&self, packet: u64) -> (aead::LessSafeKey, aead::Nonce) {
        let key = aead::UnboundKey::new(&aead::CHACHA20_POLY1305, self.key.as_ref()).expect("a key of 32 bytes");
        (aead::LessSafeKey::new(key), aead::Nonce::assume_unique_for_key(Nonce::new(&self.iv, packet).0))
    }
}
impl quic::PacketKey for Sealer {
    fn encrypt_in_place(&self, packet: u64, header: &[u8], payload: &mut [u8]) -> Result<Tag, Error> {
        let (key, nonce) = self.ready(packet);
        let tag = key.seal_in_place_separate_tag(nonce, aead::Aad::from(header), payload).map_err(|_| Error::EncryptError)?;
        Ok(Tag::from(tag.as_ref()))
    }
    fn decrypt_in_place<'a>(&self, packet: u64, header: &[u8], payload: &'a mut [u8]) -> Result<&'a [u8], Error> {
        let (key, nonce) = self.ready(packet);
        let plain = key.open_in_place(nonce, aead::Aad::from(header), payload).map_err(|_| Error::DecryptError)?;
        Ok(plain)
    }
    fn tag_len(&self) -> usize {
        aead::CHACHA20_POLY1305.tag_len()
    }
    // How much one key may seal, and how many forgeries it may turn away
    // (RFC 9001, section 6.6).
    fn confidentiality_limit(&self) -> u64 {
        u64::MAX
    }
    fn integrity_limit(&self) -> u64 {
        1 << 36
    }
}
impl Masker {
    /// Hides the kind and the number of a packet, or shows them again
    /// (RFC 9001, section 5.4.1).
    fn turn(&self, sample: &[u8], first: &mut u8, number: &mut [u8], hidden: bool) -> Result<(), Error> {
        let bad = |why: &str| Error::General(why.into());
        let key = aead::quic::HeaderProtectionKey::new(&aead::quic::CHACHA20, self.0.as_ref()).expect("a key of 32 bytes");
        let mask = key.new_mask(sample).map_err(|_| bad("a sample of the wrong length"))?;
        if number.len() > 4 {
            return Err(bad("a packet number of the wrong length"));
        }
        let shown = mask[0] & if *first & 0x80 != 0 { 0x0f } else { 0x1f };
        let plain = if hidden { *first ^ shown } else { *first };
        *first ^= shown;
        for (byte, m) in number.iter_mut().zip(&mask[1..]).take((plain & 3) as usize + 1) {
            *byte ^= m;
        }
        Ok(())
    }
}
impl quic::HeaderProtectionKey for Masker {
    fn encrypt_in_place(&self, sample: &[u8], first: &mut u8, number: &mut [u8]) -> Result<(), Error> {
        self.turn(sample, first, number, false)
    }
    fn decrypt_in_place(&self, sample: &[u8], first: &mut u8, number: &mut [u8]) -> Result<(), Error> {
        self.turn(sample, first, number, true)
    }
    fn sample_len(&self) -> usize {
        aead::quic::CHACHA20.sample_len()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use rustls::quic::Algorithm;

    /// The example in RFC 9001, appendix A.5.
    #[test]
    fn a_short_packet_is_sealed_as_the_standard_says() {
        let bytes = |hex: &str| (0..hex.len() / 2).map(|i| u8::from_str_radix(&hex[2 * i..2 * i + 2], 16).unwrap()).collect::<Vec<_>>();
        let key = |hex: &str| AeadKey::from(<[u8; 32]>::try_from(bytes(hex)).unwrap());
        let iv = Iv::from(<[u8; 12]>::try_from(bytes("e0459b3474bdd0e44a41c144")).unwrap());
        let sealer = Small.packet_key(key("c6d98ff3441c3fe1b2182094f69caa2ed4b716b65488960a7a984979fb23e1c8"), iv);
        let masker = Small.header_protection_key(key("25a282b9e82f06f21f488917a4fc8f1b73573685608597d0efcb076b0ab7a7a4"));
        let (number, mut packet) = (654_360_564, bytes("4200bff401"));
        let (header, payload) = packet.split_at_mut(4);
        let tag = sealer.encrypt_in_place(number, header, payload).unwrap();
        packet.extend(tag.as_ref());
        let turn = |packet: &mut Vec<u8>, hide: bool| {
            let (header, sample) = packet.split_at_mut(5);
            let (first, rest) = header.split_at_mut(1);
            let sample = &sample[..masker.sample_len()];
            if hide { masker.encrypt_in_place(sample, &mut first[0], &mut rest[..3]) } else { masker.decrypt_in_place(sample, &mut first[0], &mut rest[..3]) }.unwrap();
        };
        turn(&mut packet, true);
        assert_eq!(packet, bytes("4cfe4189655e5cd55c41f69080575d7999c25a5bfb"));
        turn(&mut packet, false);
        let (header, payload) = packet.split_at_mut(4);
        assert_eq!(sealer.decrypt_in_place(number, header, payload).unwrap(), [1]);
        let (header, payload) = packet.split_at_mut(4);
        assert!(sealer.decrypt_in_place(number + 1, header, payload).is_err());
    }
}
