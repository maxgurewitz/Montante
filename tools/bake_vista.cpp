// Sculpts the far land of the vista and its clouds, and looks at them once from
// the hill where the fighter stands. The game lights what comes out of it.
//
//   g++ -O3 -march=native -ffast-math -fopenmp tools/bake_vista.cpp -o /tmp/bake_vista
//   /tmp/bake_vista <folder> [hills] [land] [look] [clouds] && python3 tools/pack_vista.py <folder>
//
// Distances are in metres. +X is the game's +X, and +Y looks along its -Z.
#include <algorithm>
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <cstring>
#include <queue>
#include <string>
#include <vector>
using namespace std;
typedef vector<float> Map;
const float pi = 3.14159265f;
struct V3 { float x, y, z; };
inline float clamp01(float v) { return v < 0 ? 0 : v > 1 ? 1 : v; }
inline float step01(float a, float b, float v) { v = clamp01((v - a) / (b - a)); return v * v * (3 - 2 * v); }
inline float mix(float a, float b, float t) { return a + (b - a) * t; }
inline V3 mix(V3 a, V3 b, float t) { return { mix(a.x, b.x, t), mix(a.y, b.y, t), mix(a.z, b.z, t) }; }

// ---- Noise
inline uint32_t hashed(int x, int y, int z = 0) {
  uint32_t h = (uint32_t)x * 0x8da6b343u ^ (uint32_t)y * 0xd8163841u ^ (uint32_t)z * 0xcb1ab31fu;
  h = (h ^ (h >> 15)) * 0x85ebca6bu; h = (h ^ (h >> 13)) * 0xc2b2ae35u;
  return h ^ (h >> 16);
}
inline float chance(int x, int y, int z = 0) { return (hashed(x, y, z) & 0xffffff) / 16777216.f; }
inline float grad(uint32_t h, float x, float y) { float a = (h & 0xffff) * (2 * pi / 65536); return cosf(a) * x + sinf(a) * y; }
struct Gradients { float c[256], s[256]; Gradients() { for (int i = 0; i < 256; i++) c[i] = cosf(i * pi / 128), s[i] = sinf(i * pi / 128); } } gradients;
float noise(float x, float y, int seed = 0) {
  int i = (int)floorf(x), j = (int)floorf(y);
  float u = x - i, v = y - j, a = u * u * u * (u * (6 * u - 15) + 10), b = v * v * v * (v * (6 * v - 15) + 10);
  auto g = [&](int p, int q) { uint32_t h = hashed(i + p, j + q, seed) & 255; return gradients.c[h] * (u - p) + gradients.s[h] * (v - q); };
  return 1.5f * mix(mix(g(0, 0), g(1, 0), a), mix(g(0, 1), g(1, 1), a), b);
}
float fbm(float x, float y, int octaves, int seed = 0, float keep = .5f) {
  float sum = 0, much = .5f;
  for (int i = 0; i < octaves; i++) { sum += much * noise(x, y, seed + i); much *= keep; float t = x * 1.62f - y * 1.18f; y = x * 1.18f + y * 1.62f; x = t + 7.3f; }
  return sum;
}
float ridged(float x, float y, int octaves, int seed) {
  float sum = 0, much = .5f, last = 1;
  for (int i = 0; i < octaves; i++) { float r = 1 - fabsf(noise(x, y, seed + i)); r *= r; sum += much * r * last; last = clamp01(r * 1.4f); much *= .5f; float t = x * 1.66f - y * 1.12f; y = x * 1.12f + y * 1.66f; x = t; }
  return sum;
}

// ---- The plan: where the sea is, and where the land is pushed up
const float span = 64000;
const float eyeHeight = 640;
float away(float x, float y, float az, float r) { float a = az * pi / 180; return hypotf(x - r * sinf(a), y - r * cosf(a)); }
struct Point { float az, r, high, wide; };
// The range comes from behind on the left, passes across the far end of the bay
// and runs out into the sea as a cape.
const Point range_[] = {
  { -158, 15500, .36f, 3400 }, { -128, 14800, .55f, 3300 }, { -98, 14200, .74f, 3300 }, { -70, 14600, .66f, 3300 }, { -48, 14800, .92f, 3100 }, { -32, 14400, .80f, 2900 },
  { -19, 15400, 1.12f, 3000 }, { -7, 17600, .78f, 2900 }, { 4, 20300, .90f, 2900 }, { 14, 23400, .60f, 2700 }, { 23, 26500, .42f, 2400 }, { 31, 29500, .16f, 1800 },
};
const Point summits[] = {
  // The one that everybody remembers, with its two lower neighbours.
  { -19, 14200, 1.45f, 1500 }, { -26, 14900, .78f, 1200 }, { -13.5f, 16000, .70f, 1200 },
  { -33, 13600, .92f, 1250 }, { -40, 14900, .62f, 1200 }, { -48, 13700, 1.05f, 1400 }, { -56, 15000, .70f, 1300 }, { -66, 14000, .95f, 1400 }, { -76, 15000, .66f, 1300 },
  { -6, 17600, .84f, 1300 }, { .5f, 18600, .58f, 1200 }, { 6, 20400, .92f, 1500 }, { 11, 22200, .50f, 1300 }, { 17, 24300, .62f, 1500 }, { 24, 26800, .34f, 1400 },
  { -88, 13700, 1.02f, 1500 }, { -101, 14700, .74f, 1400 }, { -114, 14200, .98f, 1500 }, { -129, 15100, .72f, 1400 }, { -143, 14700, .88f, 1500 }, { -158, 15600, .62f, 1400 }, { 166, 11800, .24f, 1300 },
};
// Islands, and hills behind the fighter.
const Point lone[] = {
  { 27, 11800, .20f, 1100 }, { 31.5, 13000, .12f, 800 }, { 47, 17800, .30f, 1500 }, { 53, 18500, .14f, 900 }, { 41, 25500, .34f, 1900 }, { 68, 23500, .24f, 1500 }, { 86, 15500, .17f, 1100 },
  { 168, 11500, .34f, 3600 }, { 140, 13500, .28f, 3200 }, { -174, 17000, .42f, 3600 }, { 118, 17000, .22f, 2600 },
  { -58, 7600, .17f, 1800 }, { -84, 7200, .15f, 1700 }, { -36, 8600, .13f, 1500 },
};
float pushed(float x, float y) {
  float wx = x + 4200 * fbm(x / 8200, y / 8200, 4, 31), wy = y + 4200 * fbm(x / 8200, y / 8200, 4, 57), best = 0;
  int n = sizeof range_ / sizeof *range_;
  for (int i = 0; i + 1 < n; i++) {
    Point a = range_[i], b = range_[i + 1];
    float ax = a.r * sinf(a.az * pi / 180), ay = a.r * cosf(a.az * pi / 180), bx = b.r * sinf(b.az * pi / 180), by = b.r * cosf(b.az * pi / 180);
    float dx = bx - ax, dy = by - ay, t = clamp01(((wx - ax) * dx + (wy - ay) * dy) / (dx * dx + dy * dy));
    float d = hypotf(wx - ax - t * dx, wy - ay - t * dy) / mix(a.wide, b.wide, t);
    best = max(best, .46f * mix(a.high, b.high, t) * (.30f * expf(-.30f * d * d) + .70f * expf(-1.5f * d * d)));
  }
  // Summits of their own, each with the passes beside it.
  for (const Point &p : summits) { float d = away(x + .35f * (wx - x), y + .35f * (wy - y), p.az, p.r) / p.wide; best += .80f * p.high * (.72f * expf(-2.4f * d * d) + .28f * expf(-.55f * d * d)); }
  for (const Point &p : lone) { float d = away(wx, wy, p.az, p.r) / p.wide; best = max(best, p.high * expf(-1.3f * d * d)); }
  return best * (.30f + 1.15f * ridged(x / 5600, y / 5600, 4, 91) + .55f * ridged(x / 2300, y / 2300, 3, 97));
}
// Above zero is land. The bay opens to the right of straight ahead.
float shore(float x, float y) {
  float az = atan2f(x, y) * 180 / pi, r = hypotf(x, y);
  float land = -1;
  // The coast under the hill, and how far out it goes that way.
  const float coast[][2] = { { -180, 40000 }, { -72, 40000 }, { -60, 15000 }, { -46, 11200 }, { -30, 8300 }, { -16, 6300 }, { 0, 5000 }, { 14, 4700 }, { 30, 5100 }, { 48, 4600 }, { 66, 5200 }, { 84, 6400 }, { 100, 9500 }, { 114, 16000 }, { 124, 40000 }, { 180, 40000 } };
  for (int i = 0; i < 15; i++) if (az >= coast[i][0] && az <= coast[i + 1][0]) { float t = (az - coast[i][0]) / (coast[i + 1][0] - coast[i][0]), edge = mix(coast[i][1], coast[i + 1][1], t * t * (3 - 2 * t)); land = (edge - r) / 1600; }
  return max(land, 9.f * (pushed(x, y) - .062f)) + .55f * fbm(x / 3000, y / 3000, 6, 12) + .16f * fbm(x / 700, y / 700, 4, 77);
}

// ---- Rivers cut into what is pushed up
struct Land {
  int n; float cell; Map h;
  float x(int i) const { return (i + .5f) * cell - span / 2; }
  int at(int i, int j) const { return j * n + i; }
};
Map finer(const Map &h, int n) {
  Map out((size_t)4 * n * n);
  #pragma omp parallel for
  for (int j = 0; j < 2 * n; j++) for (int i = 0; i < 2 * n; i++) {
    float u = (i - .5f) / 2, v = (j - .5f) / 2; int a = (int)floorf(u), b = (int)floorf(v); u -= a; v -= b;
    auto g = [&](int p, int q) { return h[(size_t)min(n - 1, max(0, q)) * n + min(n - 1, max(0, p))]; };
    auto w = [](float t, float *o) { o[0] = .5f * (-t + 2 * t * t - t * t * t); o[1] = .5f * (2 - 5 * t * t + 3 * t * t * t); o[2] = .5f * (t + 4 * t * t - 3 * t * t * t); o[3] = .5f * (-t * t + t * t * t); };
    float wx[4], wy[4], sum = 0; w(u, wx); w(v, wy);
    for (int q = 0; q < 4; q++) for (int p = 0; p < 4; p++) sum += wx[p] * wy[q] * g(a + p - 1, b + q - 1);
    out[(size_t)j * 2 * n + i] = sum;
  }
  return out;
}
const int nx[8] = { 1, 1, 0, -1, -1, -1, 0, 1 }, ny[8] = { 0, 1, 1, 1, 0, -1, -1, -1 };
// Water finds its way to the sea from everywhere. Returns the order in which it
// was reached, the way down from each cell, and how much land drains through it.
struct Flow { vector<int> order, down; Map area; };
Flow drain(Land &l, const vector<uint8_t> &sea) {
  int n = l.n; size_t N = (size_t)n * n;
  Flow f; f.order.reserve(N); f.down.assign(N, -1); f.area.assign(N, l.cell * l.cell);
  typedef pair<float, int> Item; priority_queue<Item, vector<Item>, greater<Item>> open; vector<uint8_t> seen(N);
  for (int j = 0; j < n; j++) for (int i = 0; i < n; i++) { int k = l.at(i, j); if (sea[k] || !i || !j || i == n - 1 || j == n - 1) { open.push({ l.h[k], k }); seen[k] = 1; } }
  Map level = l.h;
  while (!open.empty()) {
    int k = open.top().second, i = k % n, j = k / n; float h = open.top().first; open.pop(); f.order.push_back(k);
    for (int d = 0; d < 8; d++) {
      int a = i + nx[d], b = j + ny[d]; if (a < 0 || b < 0 || a >= n || b >= n) continue;
      int m = l.at(a, b); if (seen[m]) continue;
      seen[m] = 1; f.down[m] = k; level[m] = max(l.h[m], h + 1e-3f); open.push({ level[m], m });
    }
  }
  // The steepest way down where there is one, and out of a hollow the way in.
  #pragma omp parallel for
  for (int j = 1; j < n - 1; j++) for (int i = 1; i < n - 1; i++) {
    int k = l.at(i, j); if (f.down[k] < 0) continue; float best = 0;
    for (int d = 0; d < 8; d++) { int m = l.at(i + nx[d], j + ny[d]); float s = (level[k] - level[m]) / (d & 1 ? 1.4142f : 1); if (s > best) best = s, f.down[k] = m; }
  }
  vector<pair<float, int>> by(N);
  for (size_t k = 0; k < N; k++) by[k] = { level[k], (int)k };
  sort(by.begin(), by.end());
  for (size_t k = 0; k < N; k++) f.order[k] = by[k].second;
  for (size_t k = N; k--;) { int c = f.order[k]; if (f.down[c] >= 0) f.area[f.down[c]] += f.area[c]; }
  return f;
}
void carve(Land &l, int rounds, float years, const Map &push, const vector<uint8_t> &sea, float rate, float steepest) {
  const float lift = .56f;
  int n = l.n;
  for (int round = 0; round < rounds; round++) {
    Flow f = drain(l, sea);
    for (int k : f.order) {
      int m = f.down[k]; if (sea[k]) { l.h[k] = 0; continue; } if (m < 0) { l.h[k] += years * lift * push[k]; continue; }
      float d = (abs(k % n - m % n) + abs(k / n - m / n) > 1 ? 1.4142f : 1) * l.cell, c = rate * years * powf(f.area[k], .45f) / d;
      l.h[k] = (l.h[k] + years * lift * push[k] + c * l.h[m]) / (1 + c);
      l.h[k] = min(l.h[k], l.h[m] + steepest * d);
    }
    // Soil creeps down the slopes and rounds the ridges a little.
    Map was = l.h; float soft = .05f;
    #pragma omp parallel for
    for (int j = 1; j < n - 1; j++) for (int i = 1; i < n - 1; i++) { int k = l.at(i, j); if (!sea[k]) l.h[k] += soft * (was[k - 1] + was[k + 1] + was[k - n] + was[k + n] - 4 * was[k]); }
  }
}
// Single drops wear gullies and lay down fans of scree.
void rain(Land &l, int drops, int seed) {
  int n = l.n; Map &h = l.h; const int life = 70;
  #pragma omp parallel for schedule(dynamic, 4096)
  for (int d = 0; d < drops; d++) {
    float x = 2 + (n - 5) * chance(d, seed, 1), y = 2 + (n - 5) * chance(d, seed, 2), vx = 0, vy = 0, speed = 1, water = 1, load = 0;
    for (int s = 0; s < life; s++) {
      int i = (int)x, j = (int)y; if (i < 2 || j < 2 || i >= n - 3 || j >= n - 3) break;
      float u = x - i, v = y - j; size_t k = l.at(i, j);
      float a = h[k], b = h[k + 1], c = h[k + n], e = h[k + n + 1], gx = mix(b - a, e - c, v), gy = mix(c - a, e - b, u), now = mix(mix(a, b, u), mix(c, e, u), v);
      if (now <= 1) break;
      vx = .25f * vx - .75f * gx; vy = .25f * vy - .75f * gy; float size = hypotf(vx, vy); if (size < 1e-5f) break; vx /= size; vy /= size;
      float tx = x + vx, ty = y + vy; int p = (int)tx, q = (int)ty; if (p < 2 || q < 2 || p >= n - 3 || q >= n - 3) break;
      float s2 = tx - p, t2 = ty - q; size_t m = l.at(p, q);
      float next = mix(mix(h[m], h[m + 1], s2), mix(h[m + n], h[m + n + 1], s2), t2), fall = next - now;
      float room = max(-fall, .04f * l.cell * .1f) * speed * water * 1.1f, put;
      if (load > room || fall > 0) put = fall > 0 ? min(fall, load) : .25f * (load - room); else put = -min(.22f * (room - load), -fall);
      load -= put;
      if (put > 0) { h[k] += put * (1 - u) * (1 - v); h[k + 1] += put * u * (1 - v); h[k + n] += put * (1 - u) * v; h[k + n + 1] += put * u * v; }
      else for (int q2 = -1; q2 <= 2; q2++) for (int p2 = -1; p2 <= 2; p2++) { float w = max(0.f, 2 - hypotf(p2 - u, q2 - v)); h[l.at(i + p2, j + q2)] += put * w / 12.6f; }
      speed = min(3.f, sqrtf(max(.01f, speed * speed - .12f * fall / (.1f * l.cell)))); water *= .985f; x = tx; y = ty;
    }
  }
}

float read(const Land &l, const Map &m, float x, float y) {
  float u = (x + span / 2) / l.cell - .5f, v = (y + span / 2) / l.cell - .5f; u = min(max(u, 0.f), l.n - 1.01f); v = min(max(v, 0.f), l.n - 1.01f);
  int i = (int)u, j = (int)v; u -= i; v -= j; size_t k = l.at(i, j);
  return mix(mix(m[k], m[k + 1], u), mix(m[k + l.n], m[k + l.n + 1], u), v);
}
// The game's sun (see dayNight.ts), by the hour.
V3 sunAt(float hour) { float o = (hour - 6) * pi / 12, s = sinf(o); V3 d = { cosf(o), .30f + .18f * s, .91f * s }; float l = sqrtf(d.x * d.x + d.y * d.y + d.z * d.z); return { d.x / l, d.y / l, d.z / l }; }
const float firstHour = 5.6f, lastHour = 18.4f;

void save(const string &file, const vector<uint8_t> &data) { FILE *f = fopen(file.c_str(), "wb"); fwrite(data.data(), 1, data.size(), f); fclose(f); printf("%s %zu\n", file.c_str(), data.size()); }
inline uint8_t eight(float v) { return (uint8_t)lrintf(255 * clamp01(v)); }

// ---- Fine things that are only worked out where they are looked at
struct Look { V3 tone, normal; float high; };
// Woods, as they are painted: heaps of round crowns, each of them light above and
// nearly black where it meets the next, with a few that stand out over the rest,
// and pointed firs higher up. From afar a true crown would be a speck, so they are
// drawn larger the farther they are, and never smaller than the eye can tell.
struct Canopy { float high, top, own, fir; };
inline Canopy canopy(float x, float y, float wide, float dense, float firs) {
  const float level = max(0.f, log2f(wide / 17)), grow = level - floorf(level); Canopy best{ 0, 0, .5f, 0 };
  for (int k = 0; k < 2; k++) {
    float pitch = 17 * exp2f(floorf(level) + k); int seed = 50 + (int)floorf(level) + k, i = (int)floorf(x / pitch), j = (int)floorf(y / pitch);
    for (int b = j - 1; b <= j + 1; b++) for (int a = i - 1; a <= i + 1; a++) {
      // The sizes change with the distance, tree by tree.
      float turn = chance(a, b, seed + 300); if (k ? turn > grow : turn < grow * .9f) continue;
      if (chance(a, b, seed + 400) > dense) continue;
      uint32_t h = hashed(a, b, seed); float u = (h & 255) / 255.f, v = (h >> 8 & 255) / 255.f, w = (h >> 16 & 255) / 255.f, own = (h >> 24) / 255.f;
      bool fir = chance(a, b, seed + 500) < firs; float px = (a + .5f + .8f * (u - .5f)) * pitch, py = (b + .5f + .8f * (v - .5f)) * pitch, R = pitch * (fir ? .36f + .14f * w : .52f + .26f * w), d = hypotf(x - px, y - py) / R; if (d >= 1) continue;
      float dome = fir ? 1 - d : sqrtf(1 - d * d), tall = pitch * (fir ? .15f + (1.0f + .7f * w) * dome : .18f + .30f * own + (w > .9f ? .45f : 0) + .58f * dome);
      if (tall > best.high) best = { tall, dome, own, fir ? 1.f : 0.f };
    }
  }
  return best;
}

// ---- The mountains, as painters build them: of planes
// A summit sends out crooked ridges. Spurs leave them to both sides, and lesser
// spurs leave those. From every crest two flat faces fall away, steep at first.
// Where faces meet there is an edge, and each is either in the light or not.
struct Crest { float ax, ay, ah, bx, by, bh, left, right; bool great; float round; };
struct Builder {
  vector<Crest> crests; int count = 0; float sharp = 1;
  float luck(int k) { return chance(count, k, 701); }
  void ridge(float x, float y, float h, float way, float fall, float size, float foot, int level) {
    int steps = level == 0 ? 9 : level == 1 ? 6 : 4; float pace = (h - foot) / fall / steps, turn = way; if (pace * steps < .05f * size || level > 3) return;
    float left = sharp * (1.22f + .78f * luck(50)), right = sharp * (1.22f + .78f * luck(51)); int hand = luck(52) < .5f ? 1 : -1;
    for (int i = 0; i < steps && h > foot; i++) {
      count++;
      // Now a shoulder, now a step.
      float own = luck(1), drop = fall * (level == 0 && i == 0 ? (fall > 1.3f * sharp ? 1.5f : .95f) : own < .3f ? .35f : own < .7f ? 1.05f : 1.65f), go = pace * (.65f + .7f * luck(2)); turn = way + (level ? .55f : .75f) * (luck(3) - .5f);
      float nx = x + go * cosf(turn), ny = y + go * sinf(turn), nh = h - go * drop;
      crests.push_back({ x, y, h, nx, ny, nh, left * (.85f + .3f * luck(4)), right * (.85f + .3f * luck(5)), level < 1, 0 });
      x = nx; y = ny; h = nh;
      if (level < 2 && h > foot) { int twice = level == 0 || luck(6) < .3f; for (int t = 0; t <= twice; t++) ridge(x, y, h - .01f * size * luck(7 + t), turn + (t ? -hand : hand) * (.85f + .5f * luck(9 + t)), sharp * (level == 2 ? .88f : .68f) * (.75f + .5f * luck(11 + t)), size, foot + (h - foot) * (level == 0 ? .0f : .25f) * luck(13 + t), level + 1); hand = -hand; }
    }
  }
};
// Where and how far, how high, which side is sheer (1 is right), and its foot.
struct Horn { float az, r, high, sheer, foot, blunt; };
const Horn horns[] = {
  // None of them may look like the next, and none may rival the great one.
  { -9, 18600, 2500, 1, 300, 700 }, { 3.5f, 20800, 4300, 1, 0, 0 }, { 9.5f, 22000, 2900, -1, 200, 500 }, { 19, 26500, 2300, 1, 0, 0 },
  { -35.5f, 17600, 2900, -1, 500, 900 }, { -45, 15800, 4500, 1, 300, 650 }, { -52, 17800, 3000, -1, 500, 0 }, { -62, 16400, 3900, 1, 400, 1000 }, { -71, 18400, 3100, 1, 500, 0 },
  { -85, 14600, 5800, 1, 300, 0 }, { -95, 17600, 3300, -1, 500, 800 }, { -108, 15800, 4700, -1, 300, 900 }, { -119, 18200, 2900, 1, 400, 0 }, { -136, 15600, 4900, 1, 300, 350 }, { -149, 18000, 3000, -1, 300, 900 }, { -161, 16600, 3500, 1, 300, 0 },
  // Lower ones behind the fighter.
  { -177, 17400, 2600, 1, 200, 800 }, { 167, 13400, 2900, -1, 150, 0 }, { 156, 16400, 1900, 1, 150, 700 }, { 143, 13800, 2000, -1, 100, 500 }, { 121, 17500, 1500, 1, 0, 300 },
  // Islands.
  { 27, 11800, 1000, 1, -40, 260 }, { 31.5f, 13000, 480, 1, -40, 0 }, { 47, 17800, 1250, -1, -40, 500 }, { 53, 18500, 600, 1, -40, 0 }, { 41, 25500, 1900, 1, -40, 0 }, { 68, 23500, 1150, -1, -40, 900 }, { 86, 15500, 800, 1, -40, 300 },
  // A low rock at the near shore.
  { 12, 6100, 800, -1, -30, 0 }, { 9.3f, 6250, 430, 1, -30, 0 }, { 14.5f, 6150, 330, 1, -30, 0 },
};
// 2 The middle distance: long wooded hills that come in from the sides, one behind
// the other, and lead the eye to the range. Which way, how far, and how high.
typedef vector<V3> Line;
const Line hills_[] = {
  // The first of them begin right below the meadow, and frame the view.
  { { -92, 3100, 200 }, { -76, 2800, 430 }, { -62, 2800, 455 }, { -50, 2950, 330 }, { -40, 3200, 190 }, { -31, 3500, 60 } },
  { { 40, 3700, 40 }, { 50, 3200, 210 }, { 63, 2900, 360 }, { 77, 2900, 300 }, { 92, 3300, 110 } },
  { { 122, 3500, 90 }, { 138, 3000, 330 }, { 155, 2800, 440 }, { 172, 2900, 350 }, { -174, 3200, 210 }, { -160, 3500, 80 } },
  { { -98, 5200, 560 }, { -84, 5600, 830 }, { -72, 5900, 760 }, { -62, 6300, 590 }, { -52, 6900, 430 }, { -43, 7600, 230 }, { -37, 8200, 40 } },
  { { -84, 8800, 1250 }, { -72, 9000, 1480 }, { -63, 9300, 1220 }, { -54, 9700, 1130 }, { -45, 10200, 760 }, { -37, 10700, 420 }, { -31, 11000, 90 } },
  { { -58, 12200, 1900 }, { -49, 12400, 2050 }, { -41, 12500, 1560 }, { -34, 12600, 1250 }, { -29, 12700, 700 } },
  { { -108, 7200, 350 }, { -119, 7600, 900 }, { -130, 8100, 1060 }, { -142, 8500, 730 }, { -153, 8700, 260 } },
  { { -98, 11300, 1300 }, { -110, 11600, 1750 }, { -124, 11800, 1420 }, { -139, 11900, 1650 }, { -153, 12200, 1050 }, { -168, 12000, 560 } },
  { { -160, 7400, 260 }, { -173, 7800, 720 }, { 173, 8200, 830 }, { 159, 8300, 560 }, { 148, 8600, 180 } },
  { { 172, 10900, 900 }, { 160, 11200, 1200 }, { 146, 11300, 850 }, { 132, 11600, 980 }, { 121, 12300, 480 }, { 113, 13000, 90 } },
};
// The mountain that everybody remembers is laid out by hand, after Friedrich's
// Watzmann: one long sweep to the right, a sheer side to the left, a tower next
// to it and teeth in the gap. To the right, towards the eye, and how high.
const Line great[] = {
  { { 0, 0, 6350 }, { 420, 60, 5720 }, { 1250, 120, 4980 }, { 1750, 60, 4620 }, { 2900, 120, 3560 }, { 4200, 0, 2480 }, { 5900, -150, 1250 }, { 7600, 0, 250 } },
  { { 0, 0, 6350 }, { -260, 30, 5560 }, { -520, 0, 5280 }, { -820, -40, 4420 }, { -1120, 20, 4060 } },
  { { -1120, 20, 4060 }, { -1230, 0, 4420 }, { -1330, 30, 4080 }, { -1450, 0, 4340 }, { -1560, 0, 4020 }, { -1900, -60, 4560 }, { -2150, -40, 5080 } },
  { { -2150, -40, 5080 }, { -2420, 0, 4520 }, { -2950, 80, 4060 }, { -3900, 0, 3180 }, { -5200, 100, 2300 } },
  { { -2150, -40, 5080 }, { -2080, 500, 4180 }, { -2350, 1200, 3320 }, { -2250, 2100, 2450 }, { -2700, 3200, 1550 }, { -2650, 4500, 700 } },
  { { 0, 0, 6350 }, { 190, 420, 5480 }, { 90, 1000, 4700 }, { 520, 1750, 3720 }, { 380, 2600, 2900 }, { 850, 3500, 1950 }, { 760, 4700, 900 }, { 1000, 5600, 300 } },
  { { -520, 0, 5280 }, { -640, 620, 4250 }, { -1050, 1400, 3350 }, { -960, 2300, 2500 }, { -1300, 3400, 1500 }, { -1200, 4600, 600 } },
  { { 1250, 120, 4980 }, { 1480, 700, 4120 }, { 1900, 1500, 3250 }, { 1820, 2400, 2420 }, { 2300, 3500, 1400 }, { 2400, 4700, 450 } },
  { { 2900, 120, 3560 }, { 3150, 800, 2800 }, { 3550, 1700, 1950 }, { 3500, 2700, 1200 }, { 3900, 3900, 350 } },
  { { 4200, 0, 2480 }, { 4600, 900, 1700 }, { 4900, 2000, 900 }, { 5200, 3100, 250 } },
  { { 0, 0, 6350 }, { 100, -900, 5000 }, { -200, -2200, 3600 }, { 100, -4000, 2000 } },
  { { 1750, 60, 4620 }, { 1900, -1200, 3300 }, { 1700, -2800, 1900 } }, { { -2150, -40, 5080 }, { -2300, -1200, 3700 }, { -2100, -2800, 2200 } },
};
const float greatAz = -20.5f, greatFar = 15900;
void raise(Land &l) {
  // What the rain has rounded lies at their feet.
  for (float &h : l.h) if (h > 0) h *= .36f;
  Builder b;
  { float a = greatAz * pi / 180, c = cosf(a), t = sinf(a);
    auto there = [&](V3 p) { return V3{ greatFar * t + p.x * c - p.y * t, greatFar * c - p.x * t - p.y * c, p.z }; };
    for (const Line &line : great) for (size_t i = 0; i + 1 < line.size(); i++) {
      b.count += 13; V3 p = there(line[i]), q = there(line[i + 1]); bool high = p.z > 3800; float s0 = (high ? 1.85f : 1.55f) + .5f * b.luck(30), s1 = (high ? 1.60f : 1.40f) + .5f * b.luck(31);
      b.crests.push_back({ p.x, p.y, p.z, q.x, q.y, q.z, s0, s1, true, 0 });
      // Small ribs between the great ridges.
      float way = atan2f(q.y - p.y, q.x - p.x); for (int k = 0; k < 2; k++) for (int side = -1; side <= 1; side += 2) { float at = .25f + .5f * k + .2f * b.luck(32 + k); b.count += 3; b.ridge(mix(p.x, q.x, at), mix(p.y, q.y, at), mix(p.z, q.z, at) - 25, way + side * (1.0f + .4f * b.luck(34)), .84f + .22f * b.luck(35), 2600, max(200.f, mix(p.z, q.z, at) - 2000 - 1100 * b.luck(36)), 2); }
    } }
  for (const Horn &p : horns) {
    float a = p.az * pi / 180, x = p.r * sinf(a), y = p.r * cosf(a), along = p.sheer > 0 ? -a : pi - a; b.count += 97; bool crag = p.r < 7000; float k = b.sharp = crag ? 2.6f : 1;
    // One long ridge, one sheer one, and three or four across the range.
    float front = -pi / 2 - a, ex = x, ey = y, eh = p.high;
    // Some end in a broken wall and not in a point.
    if (p.blunt > 0) for (int i = 0; i < 3; i++) { float go = p.blunt / 3, dip = (i == 1 ? 1 : .2f) * .24f * go * (1 + b.luck(40 + i)), nx = ex + go * cosf(along + .5f * (b.luck(43 + i) - .5f)), ny = ey + go * sinf(along + .5f * (b.luck(43 + i) - .5f)); b.crests.push_back({ ex, ey, eh, nx, ny, eh - dip, 1.9f * k, 1.9f * k, true, 0 }); ex = nx; ey = ny; eh -= dip; }
    b.ridge(ex, ey, eh, along, 1.75f * k, p.high, p.foot, 0); b.ridge(x, y, p.high, along + pi + .25f * (b.luck(20) - .5f), .60f * k, p.high, p.foot, 0);
 b.ridge(x, y, p.high, front + .62f * p.sheer, 1.02f * k, p.high, p.foot, 0); b.ridge(x, y, p.high, front - .50f * p.sheer, .88f * k, p.high, p.foot, 0); b.ridge(x, y, p.high, front + pi + .3f, .95f * k, p.high, p.foot, 0);
  }
  for (const Line &line : hills_) for (size_t i = 0; i + 1 < line.size(); i++) {
    b.count += 11; auto there = [&](V3 p) { float a = p.x * pi / 180; return V3{ p.y * sinf(a), p.y * cosf(a), p.z }; }; V3 p = there(line[i]), q = there(line[i + 1]);
    b.crests.push_back({ p.x, p.y, p.z, q.x, q.y, q.z, .50f, .50f, true, min(420.f, .09f * line[i].y) });
    // Folds run down from them on both sides.
    for (int side = -1; side <= 1; side += 2) for (int k = 0; k < 2; k++) { float at = (k + .25f + .5f * b.luck(60 + k + side)) / 2, way = atan2f(q.y - p.y, q.x - p.x) + side * (1.1f + .5f * b.luck(63 + k)), x = mix(p.x, q.x, at), y = mix(p.y, q.y, at), h = mix(p.z, q.z, at) - 15, go = h / .40f; b.crests.push_back({ x, y, h, x + go * cosf(way), y + go * sinf(way), 10, .62f, .62f, false, 260 }); }
  }
  printf("%d crests\n", (int)b.crests.size()); fflush(stdout);
  Map up(l.h.size(), -1e4f); const int n = l.n;
  // No edge in nature is straight for long.
  Map bentX(l.h.size()), bentY(l.h.size());
  #pragma omp parallel for
  for (int j = 0; j < n; j++) for (int i = 0; i < n; i++) { float x = l.x(i), y = l.x(j), k = 300 * min(1.f, hypotf(x, y) / 14000), a = x / 1700, b = y / 1700; size_t w = l.at(i, j); bentX[w] = k * fbm(a, b, 5, 601, .44f); bentY[w] = k * fbm(a, b, 5, 611, .44f); }
  #pragma omp parallel for schedule(dynamic, 32)
  for (int band = 0; band < n; band += 32) for (const Crest &c : b.crests) {
    float top = max(c.ah, c.bh), reach = c.great ? min(8000.f, top / .42f) : min(4200.f, top / .75f);
    int j0 = max(band, (int)((min(c.ay, c.by) - reach + span / 2) / l.cell)), j1 = min(band + 31, (int)((max(c.ay, c.by) + reach + span / 2) / l.cell)); if (j0 > j1) continue;
    int i0 = max(0, (int)((min(c.ax, c.bx) - reach + span / 2) / l.cell)), i1 = min(n - 1, (int)((max(c.ax, c.bx) + reach + span / 2) / l.cell));
    float dx = c.bx - c.ax, dy = c.by - c.ay, q = 1 / (dx * dx + dy * dy), len = sqrtf(1 / q), own = chance((int)c.ax, (int)c.ay, 77), bend = (.07f + .16f * own) * top, skirt = c.great ? (.36f + .18f * own) * top : 1e6f;
    for (int j = j0; j <= j1; j++) for (int i = i0; i <= i1; i++) {
      size_t w = l.at(i, j); float px = l.x(i) + bentX[w] - c.ax, py = l.x(j) + bentY[w] - c.ay, t = clamp01((px * dx + py * dy) * q), ex = px - t * dx, ey = py - t * dy, d = sqrtf(ex * ex + ey * ey + c.round * c.round) - c.round, side = (px * dy - py * dx) / len;
      float s = mix(c.left, c.right, .5f + .5f * side / max(d, 1.f)), high = c.ah + (c.bh - c.ah) * t - s * min(d, bend) - .80f * s * max(0.f, min(d, skirt) - bend) - .46f * s * max(0.f, d - skirt) - (c.great ? .7f : 1.1f) * max(0.f, d - .6f * reach);
      float &h = up[l.at(i, j)]; if (high > h) h = high;
    }
  }
  // They come down to the water slowly. How far is it?
  const int m = 1024, q = n / m; Map wet((size_t)m * m);
  #pragma omp parallel for
  for (int j = 0; j < m; j++) for (int i = 0; i < m; i++) wet[(size_t)j * m + i] = shore(l.x(i * q), l.x(j * q)) < 0 ? 0 : 1e6f;
  const float one = l.cell * q, two = one * 1.4142f; auto least = [&](int k, int o, float by) { wet[k] = min(wet[k], wet[k + o] + by); };
  for (int j = 1; j < m - 1; j++) for (int i = 1; i < m - 1; i++) { int k = j * m + i; least(k, -1, one); least(k, -m, one); least(k, -m - 1, two); least(k, -m + 1, two); }
  for (int j = m - 2; j > 0; j--) for (int i = m - 2; i > 0; i--) { int k = j * m + i; least(k, 1, one); least(k, m, one); least(k, m + 1, two); least(k, m - 1, two); }
  Land far; far.n = m; far.cell = one; far.h = wet;
  #pragma omp parallel for schedule(dynamic, 16)
  for (int j = 0; j < n; j++) for (int i = 0; i < n; i++) {
    size_t k = l.at(i, j); if (up[k] < 5) continue; float x = l.x(i), y = l.x(j), dry = read(far, far.h, x, y), away = hypotf(x, y), foot = away < 6900 ? 1 : .05f + .95f * step01(-200, min(3000.f, .9f * max(up[k], 400.f)), dry + 500 * fbm(x / 1500, y / 1500, 3, 621));
    if (l.h[k] > 0 || up[k] > 30) l.h[k] = max(l.h[k], up[k] * foot);
  }
}
void bakeLand(const string &folder, bool hills) {
  // From coarse to fine, so that the great valleys come first. The hills take
  // the longest and are kept, for when only the mountains change.
  Land l; const string keep = folder + "/hills.bin";
  if (!hills) { l.n = 4096; l.cell = span / l.n; l.h.resize((size_t)l.n * l.n); FILE *kept = fopen(keep.c_str(), "rb"); if (!kept || fread(l.h.data(), 4, l.h.size(), kept) != l.h.size()) { printf("raise the hills first\n"); return; } fclose(kept); }
  else {
  l.n = 512; l.cell = span / l.n; l.h.assign((size_t)l.n * l.n, 0);
  vector<uint8_t> sea; Map push;
  auto plan = [&]() {
    sea.assign((size_t)l.n * l.n, 0); push.assign((size_t)l.n * l.n, 0);
    #pragma omp parallel for schedule(dynamic, 8)
    for (int j = 0; j < l.n; j++) for (int i = 0; i < l.n; i++) {
      float x = l.x(i), y = l.x(j), s = shore(x, y); size_t k = l.at(i, j);
      sea[k] = s < 0; push[k] = (.012f + pushed(x, y)) * step01(-.05f, 1.1f, s);
    }
  };
  plan();
  #pragma omp parallel for
  for (int j = 0; j < l.n; j++) for (int i = 0; i < l.n; i++) { size_t k = l.at(i, j); l.h[k] = sea[k] ? 0 : 900 * push[k] * (1 + .5f * fbm(i * .07f, j * .07f, 5, 3)); }
  const float rate = .000108f;
  carve(l, 90, 260, push, sea, rate, 1.0f); printf("512\n"); fflush(stdout);
  for (int level = 0; level < 2; level++) {
    l.h = finer(l.h, l.n); l.n *= 2; l.cell /= 2; plan();
    #pragma omp parallel for
    for (int j = 0; j < l.n; j++) for (int i = 0; i < l.n; i++) l.h[l.at(i, j)] += (level ? 16 : 34) * fbm(i * .11f, j * .11f, 3, 41 + level) * step01(0, 400, l.h[l.at(i, j)]);
    carve(l, level ? 14 : 30, level ? 90 : 130, push, sea, rate, level ? 1.75f : 1.35f); printf("%d\n", l.n); fflush(stdout);
  }
  float top = 0; for (int j = 0; j < l.n; j++) for (int i = 0; i < l.n; i++) { float x = l.x(i), y = l.x(j), r = hypotf(x, y); if (r < 24000) top = max(top, l.h[l.at(i, j)]); }
  printf("highest %.0f\n", top);
  // Wear gives a range one even crest. Its summits stand out from that again.
  float scale = 4900 / top;
  #pragma omp parallel for
  for (int j = 0; j < l.n; j++) for (int i = 0; i < l.n; i++) {
    float x = l.x(i), y = l.x(j), wx = x + 900 * fbm(x / 3600, y / 3600, 5, 131), wy = y + 900 * fbm(x / 3600, y / 3600, 5, 157), best = 0, own = 0;
    for (const Point &p : summits) { float d = away(wx, wy, p.az, p.r + 700) / (1.25f * p.wide); best = max(best, p.high * expf(-1.15f * d)); }
    for (const Point &p : lone) own = max(own, expf(-.35f * powf(away(x, y, p.az, p.r) / p.wide, 2)));
    l.h[l.at(i, j)] *= mix(.69f + .52f * best + .16f * fbm(x / 1500, y / 1500, 4, 171), .98f, own);
  }
  top = 0; for (int j = 0; j < l.n; j++) for (int i = 0; i < l.n; i++) if (hypotf(l.x(i), l.x(j)) < 24000) top = max(top, l.h[l.at(i, j)]);
  scale = 2500 / top; printf("summit %.0f\n", top);
  for (float &v : l.h) v = (v > 0 ? scale * v : v);
  rain(l, 5200000, 1);
  l.h = finer(l.h, l.n); l.n *= 2; l.cell /= 2;
  #pragma omp parallel for
  for (int j = 0; j < l.n; j++) for (int i = 0; i < l.n; i++) { float &h = l.h[l.at(i, j)]; h += 9 * step01(150, 1400, h) * fbm(i * .09f, j * .09f, 3, 71); }
  rain(l, 6000000, 2);
  FILE *kept = fopen(keep.c_str(), "wb"); fwrite(l.h.data(), 4, l.h.size(), kept); fclose(kept);
  }
  raise(l);
  printf("rained on %d\n", l.n); fflush(stdout);
  int n = l.n, half = n / 2;
  // Shelving sea floor, a beach, and the hill that one stands on.
  #pragma omp parallel for schedule(dynamic, 16)
  for (int j = 0; j < n; j++) for (int i = 0; i < n; i++) {
    float x = l.x(i), y = l.x(j), s = shore(x, y), &h = l.h[l.at(i, j)];
    if (s < 0) h = -2 - 60 * step01(0, 1.1f, -s) - 20 * -s; else h = max(h * step01(-.01f, .10f, s) , .6f) + 1.5f;
    float r = hypotf(x, y), down = eyeHeight - 90 - .128f * r + 60 * fbm(x / 900, y / 900, 4, 8), lid = eyeHeight - .118f * r + 16000 * step01(2600, 9500, r) * step01(2600, 9500, r);
    float mine = step01(6500, 2200, r);
    h = mix(h, max(h, max(down, 3.f)), s > 0 ? mine : mine * 0); if (s > 0) h = min(h, max(lid, 1.f));
  }
  // Light. How open the sky is, and from when until when the sun gets here.
  int m = half; Land c; c.n = m; c.cell = span / m; c.h.assign((size_t)m * m, 0);
  #pragma omp parallel for
  for (int j = 0; j < m; j++) for (int i = 0; i < m; i++) { size_t k = l.at(2 * i, 2 * j); c.h[c.at(i, j)] = max(0.f, .25f * (l.h[k] + l.h[k + 1] + l.h[k + n] + l.h[k + n + 1])); }
  Map open((size_t)m * m), rise((size_t)m * m, 12), set_((size_t)m * m, 12), rough((size_t)m * m);
  #pragma omp parallel for schedule(dynamic, 16)
  for (int j = 0; j < m; j++) for (int i = 0; i < m; i++) {
    float x = c.x(i), y = c.x(j), h = c.h[c.at(i, j)], sum = 0;
    for (int d = 0; d < 12; d++) { float a = (d + .5f) * pi / 6, best = 0; for (float r = c.cell; r < 9000; r *= 1.55f) best = max(best, (read(c, c.h, x + r * cosf(a), y + r * sinf(a)) - h) / r); sum += 1 - best / sqrtf(1 + best * best); }
    open[c.at(i, j)] = sum / 12;
  }
  const int hours = 64; vector<uint8_t> dark((size_t)m * m);
  for (int side = 0; side < 2; side++) {
    fill(dark.begin(), dark.end(), 0);
    for (int t = 0; t <= hours; t++) {
      float hour = side ? 12 + t * (lastHour - 12) / hours : 12 - t * (12 - firstHour) / hours; V3 d = sunAt(hour); float flat = hypotf(d.x, d.y), slope = d.z / flat, ux = d.x / flat, uy = d.y / flat;
      #pragma omp parallel for schedule(dynamic, 16)
      for (int j = 0; j < m; j++) for (int i = 0; i < m; i++) {
        size_t k = c.at(i, j); if (dark[k]) continue;
        float x = c.x(i), y = c.x(j), h = c.h[k] + 2, r = 1.5f * c.cell; bool hit = slope < -.03f;
        for (; r < 22000 && !hit; r += max(c.cell, .035f * r)) { float ray = h + slope * r + r * r / 14600000.f; if (ray > 6300) break; if (read(c, c.h, x + r * ux, y + r * uy) > ray) hit = true; }
        if (hit) dark[k] = 1; else (side ? set_ : rise)[k] = hour;
      }
    }
  }
  printf("lit\n"); fflush(stdout);
  auto soften = [&](Map &a) { Map b = a; 
    #pragma omp parallel for
    for (int j = 1; j < m - 1; j++) for (int i = 1; i < m - 1; i++) { size_t k = c.at(i, j); a[k] = .25f * b[k] + .125f * (b[k - 1] + b[k + 1] + b[k - m] + b[k + m]) + .0625f * (b[k - m - 1] + b[k - m + 1] + b[k + m - 1] + b[k + m + 1]); } };
  soften(rise); soften(set_); soften(open);
  // Rivers run where much land drains. Where it is steep they fall.
  Map water((size_t)m * m);
  { vector<uint8_t> wet((size_t)m * m); for (size_t k = 0; k < wet.size(); k++) wet[k] = c.h[k] <= 0; Flow f = drain(c, wet); for (size_t k = 0; k < wet.size(); k++) water[k] = f.area[k] > 1.5e6f ? min(1.6f, .75f + .22f * log2f(f.area[k] / 1.5e6f)) : 0; 
    // Great falls come down from where the eye will look for them.
    const float falls[][2] = { { -15.5f, 1500 }, { -47, 1300 }, { -88, 1700 }, { -131, 1400 }, { 163, 1000 }, { 27.3f, 430 } };
    for (auto &p : falls) {
      float a = p[0] * pi / 180, r = 5000; while (r < 26000 && read(c, c.h, r * sinf(a), r * cosf(a)) < p[1]) r += 20; if (r >= 26000) continue;
      int i = (int)((r * sinf(a) + span / 2) / c.cell), j = (int)((r * cosf(a) + span / 2) / c.cell);
      for (int k = c.at(i, j); k >= 0 && c.h[k] > 0; k = f.down[k]) { water[k] = max(water[k], 1.05f); }
    }
    soften(water); }
  FILE *kept = fopen((folder + "/land.bin").c_str(), "wb"); fwrite(&n, 4, 1, kept); for (Map *map : { &l.h, &c.h, &open, &rise, &set_, &water }) fwrite(map->data(), 4, map->size(), kept); fclose(kept);
}
void lookAround(const string &folder) {
  Land l, c; Map open, rise, set_, water; int n;
  FILE *kept = fopen((folder + "/land.bin").c_str(), "rb"); if (!kept || fread(&n, 4, 1, kept) != 1) { printf("sculpt the land first\n"); return; }
  const int m = n / 2; l.n = n; l.cell = span / n; c.n = m; c.cell = span / m;
  l.h.resize((size_t)n * n); for (Map *map : { &c.h, &open, &rise, &set_, &water }) map->resize((size_t)m * m);
  for (Map *map : { &l.h, &c.h, &open, &rise, &set_, &water }) if (fread(map->data(), 4, map->size(), kept) != map->size()) return;
  fclose(kept);
  // ---- One look around from the hill
  const int W = 6144, H = 640, across = 2, down = 3; const float low = -15 * pi / 180, high = 25 * pi / 180;
  vector<uint8_t> tone((size_t)W * H * 3), shape((size_t)W * H * 3), when((size_t)W * H * 3);
  auto sample = [&](float x, float y, float r, float fine) {
    Look out; float h = read(l, l.h, x, y), e = max(l.cell, .9f * fine);
    float hx = read(l, l.h, x + e, y) - read(l, l.h, x - e, y), hy = read(l, l.h, x, y + e) - read(l, l.h, x, y - e);
    float sx = hx / (2 * e), sy = hy / (2 * e), steep = hypotf(sx, sy);
    // Crags break up what is steep, and crowns what is wooded.
    float crag = step01(.45f, 1.0f, steep), detail = 0, dx = 0, dy = 0, stroke = 0;
    // Clefts run down each face, side by side like strokes of a brush, some deep
    // and some hardly there. Each face has one direction, or goes from one to the next.
    if (crag > 0 || h > 1500) {
      float turn = atan2f(sy, sx) * 12 / pi, first = floorf(turn), part = step01(.3f, .7f, turn - first), g = max(3.f, .6f * fine), much = .8f * crag;
      for (int k = 0; k < 2; k++) {
        float weight = k ? part : 1 - part, a = (first + k) * pi / 12, c0 = cosf(a), s0 = sinf(a); if (weight < .01f) continue; int own = 220 + 7 * (((int)first + k + 24) % 24);
        auto strokes = [&](float px, float py) { float v = px * c0 + py * s0, u = py * c0 - px * s0 + 60 * noise(px / 420, py / 420, 199); return 46 * (1 - 2 * fabsf(noise(u / 260, v / 900, own))) + 20 * (1 - 2 * fabsf(noise(u / 105, v / 380, own + 1))) + 7 * noise(u / 38, v / 110, own + 2) + 5 * noise(px / 45, py / 45, 198); };
        float here = strokes(x, y), v = x * c0 + y * s0, u = y * c0 - x * s0; detail += weight * here; dx += weight * much * (strokes(x + g, y) - here) / g; dy += weight * much * (strokes(x, y + g) - here) / g;
        stroke += weight * crag * (noise(u / 170, v / 520, own + 3) + .5f * noise(u / 60, v / 210, own + 4));
      }
      detail *= .5f * much;
    }
    // Green climbs the lower slopes, steep as they are, and gives up by and by.
    float climbs = .62f * step01(2000, 500, h) * step01(3000, 7000, r), fineWood = fbm(x / 170, y / 170, 4, 305);
    float wood = step01(2050, 1750, h + 260 * fbm(x / 900, y / 900, 4, 300)) * step01(1.25f, .80f, steep + .35f * fineWood + .35f * stroke - climbs) * step01(-.10f, .06f, fbm(x / 1300, y / 1300, 5, 310) + .30f * step01(.10f, .32f, steep) + .05f + .03f * step01(6000, 8000, r)) * step01(8, 30, h);
    Canopy tree{ 0, 0, .5f, 0 }; float wide = max(17.f, .0068f * r), dense = 0;
    if (wood > .02f && r < 24000) {
      // Groves and single trees at the borders, and clearings with a shape.
      dense = step01(.25f, .75f, wood + .30f * noise(x / 110, y / 110, 33) + .30f * noise(x / 330, y / 330, 34)) * .97f;
      float firs = step01(350, 1150, h + 330 * fbm(x / 800, y / 800, 3, 36)) * .93f + .05f, g = max(.07f * wide, .5f * fine); tree = canopy(x, y, wide, dense, firs);
      // The heaps are heaped up themselves, and leaves make them rough.
      // Their sizes may not follow the distance smoothly, or they would be drawn out along the view.
      const float level = log2f(wide / 17), fade = level - floorf(level), a0 = 17 * exp2f(floorf(level)), a1 = 2 * a0;
      auto heap = [](float px, float py, float a) { return 1.1f * a * fbm(px / (4.2f * a), py / (4.2f * a), 2, 37) + .16f * a * noise(px / (.24f * a), py / (.24f * a), 38); };
      auto lumps = [&](float px, float py) { return (1 - fade) * heap(px, py, a0) + fade * heap(px, py, a1); };
      float here = lumps(x, y), less = min(1.f, dense * 1.6f); auto held = [](float v) { return max(-1.7f, min(1.7f, v)); };
      dx += less * held((canopy(x + g, y, wide, dense, firs).high - tree.high + lumps(x + g, y) - here) / g); dy += less * held((canopy(x, y + g, wide, dense, firs).high - tree.high + lumps(x, y + g) - here) / g); detail += less * max(0.f, here);
    }
    sx += dx; sy += dy; float nz = 1 / sqrtf(1 + sx * sx + sy * sy); out.normal = { -sx * nz, -sy * nz, nz };
    out.high = h + detail + tree.high;
    float mottled = fbm(x / 260, y / 260, 5, 320), fineSpeck = fbm(x / 30, y / 30, 3, 330), broad = fbm(x / 2600, y / 2600, 4, 340);
    // From the bottom up: meadows, wood, alps, rock, snow.
    V3 grass = mix(V3{ .082f, .118f, .036f }, V3{ .158f, .150f, .062f }, clamp01(.45f + 1.1f * mottled + .5f * broad)), t = grass;
    V3 alp = mix(V3{ .15f, .165f, .055f }, V3{ .22f, .195f, .095f }, clamp01(.5f + 1.4f * mottled)); t = mix(t, alp, step01(1250, 1900, h));
    // Every crown has a green of its own, from nearly blue to nearly yellow.
    V3 leaf = mix(mix(V3{ .034f, .068f, .022f }, V3{ .118f, .150f, .038f }, clamp01(.15f + .75f * tree.own + .5f * mottled)), mix(V3{ .016f, .038f, .022f }, V3{ .040f, .070f, .032f }, tree.own), tree.fir);
    float lightOf = tree.high > 0 ? .20f + 1.05f * tree.top * tree.top : .16f; leaf = { leaf.x * lightOf, leaf.y * lightOf, leaf.z * lightOf };
    t = mix(t, leaf, tree.high > 0 ? .97f : .80f * step01(.35f, .9f, dense));
    float strata = sinf((h + .25f * x * .2f + 40 * mottled) / 27) * .5f + .5f; V3 rock = mix(V3{ .175f, .158f, .145f }, V3{ .335f, .305f, .270f }, clamp01(.22f * strata + .48f + .35f * mottled + .3f * fineSpeck + .8f * stroke)); rock = mix(rock, V3{ .30f, .235f, .185f }, .5f * clamp01(.4f + 2 * broad));
    t = mix(t, rock, (1 - .9f * step01(0, 4, tree.high)) * max(step01(.78f, 1.10f, steep + .12f * fineSpeck + .28f * stroke + .3f * mottled - climbs), step01(1950, 2500, h + 300 * mottled + 260 * stroke) * .9f));
    // Snow lies longest where the sun comes least, and slides off what is steep.
    float shade = .5f + .5f * (-out.normal.y * .9f + .2f), line = 2450 - 900 * (shade - .5f) + 1100 * fbm(x / 3400, y / 3400, 3, 345) + 300 * mottled + 620 * stroke;
    // Rock comes through along the ribs of a face, more of it the steeper it is.
    float bare = .50f * step01(1.25f, 2.3f, steep) * step01(5600, 3400, h) + .55f * crag * max(0.f, stroke) + .10f * mottled, cover = step01(line - 200, line + 420, h) * step01(.56f, .36f, bare);
    t = mix(t, V3{ .86f, .88f, .91f }, cover);
    // Sand, and white water where the swell breaks.
    float beach = step01(9, 3.2f, h) * step01(.20f, .08f, steep); t = mix(t, V3{ .52f, .44f, .31f }, beach);
    // Water is marked with a blue that nothing else here has. The game gives it the sky.
    float wet = read(c, water, x, y); wet = step01(.32f, .62f, wet + (.12f + .5f * step01(.3f, .8f, steep)) * fineSpeck) * step01(3, 9, h);
    if (wet > 0) { float fall = step01(.20f, .40f, steep); t = mix(t, mix(V3{ .02f, .12f, .95f }, V3{ .93f, .95f, .97f }, fall), wet); out.normal = mix(out.normal, V3{ 0, 0, 1 }, wet * (1 - fall)); }
    out.tone = t; return out;
  };
  struct Hit { V3 tone, normal; float far, rise, set, land, shallow, foam; };
  #pragma omp parallel for schedule(dynamic, 16)
  for (int w = 0; w < W; w++) {
    vector<Hit> sum(H, Hit{ { 0, 0, 0 }, { 0, 0, 0 }, 0, 0, 0, 0, 0, 0 });
    for (int s = 0; s < across; s++) {
      float az = ((w + (s + .5f) / across) / W - .5f) * 2 * pi, ux = sinf(az), uy = cosf(az); int row = 0, rows = H * down; float pixel = (high - low) / rows;
      for (float r = 600; r < 46000 && row < rows; ) {
        float x = r * ux, y = r * uy, h = fabsf(x) < span / 2 - 50 && fabsf(y) < span / 2 - 50 ? read(l, l.h, x, y) : -50, curve = r * r / 14600000.f, fine = r * pixel * down;
        float stride = max(1.2f, r * .00042f);
        if (h > .3f) {
          // Look closer only if something here can rise above what is in front.
          float best = atan2f(h + 45 + .022f * r - curve - eyeHeight, r); int reach = (int)((best - low) / pixel);
          if (reach >= row) {
            Look k = sample(x, y, r, fine); float tall = atan2f(k.high - curve - eyeHeight, r); int to = min(rows - 1, (int)floorf((tall - low) / pixel - .5f));
            if (to >= row) {
              float o = read(c, open, x, y), up = read(c, rise, x, y), dn = read(c, set_, x, y), dim = .30f + .70f * o;
              for (; row <= to; row++) {
                Hit &a = sum[row / down]; a.land++; a.tone.x += k.tone.x * dim; a.tone.y += k.tone.y * dim; a.tone.z += k.tone.z * dim; a.normal.x += k.normal.x; a.normal.y += k.normal.y; a.normal.z += k.normal.z; a.far += logf(r); a.rise += up; a.set += dn; }
            }
          }
        } else {
          // Water in front of a far shore.
          int to = min(rows - 1, (int)floorf((atan2f(-curve - eyeHeight, r) - low) / pixel - .5f));
          if (to >= row) { float shallow = read(l, l.h, x, y), foam = 0; if (shallow > -14) foam = step01(-9, -1, shallow) * clamp01(.5f + 2.2f * noise(x / 26, y / 26, 60) + 1.2f * sinf(shallow * 1.3f));
            for (; row <= to; row++) { Hit &a = sum[row / down]; a.shallow += expf(shallow / 7); a.foam += foam; } }
        }
        r += stride;
      }
      // Everything else is open sea or sky. Keep the tables whole.
    }
    Hit last = { { 0, 0, 0 }, { 0, 0, 1 }, logf(40000), 12, 12, 0, 0, 0 }; const float all = across * down;
    for (int v = 0; v < H; v++) {
      Hit a = sum[v]; size_t k = 3 * ((size_t)(H - 1 - v) * W + w); float land = a.land / all;
      if (a.land > 0) {
        float q = 1 / a.land, len = 1 / (sqrtf(a.normal.x * a.normal.x + a.normal.y * a.normal.y + a.normal.z * a.normal.z) + 1e-6f);
        a.tone = { a.tone.x * q, a.tone.y * q, a.tone.z * q }; a.normal = { a.normal.x * len, a.normal.y * len, a.normal.z * len }; a.rise *= q; a.set *= q; a.far *= q; last = a;
      } else {
        // The land of a silhouette goes on behind it, so that its edge keeps its color.
        V3 water = { a.shallow / all, a.foam / all, 0 }; bool under = low + (high - low) * (v + .5f) / H < -.0135f; a = last; if (under) a.tone = water;
      }
      tone[k] = eight(powf(a.tone.x, 1 / 2.2f)); tone[k + 1] = eight(powf(a.tone.y, 1 / 2.2f)); tone[k + 2] = eight(powf(a.tone.z, 1 / 2.2f));
      shape[k] = eight(.5f + .5f * a.normal.x); shape[k + 1] = eight(.5f + .5f * a.normal.y); shape[k + 2] = eight(land);
      when[k] = eight((a.rise - firstHour) / (12 - firstHour)); when[k + 1] = eight((a.set - 12) / (lastHour - 12)); when[k + 2] = eight((a.far - logf(1000)) / (logf(50000) - logf(1000)));
    }
  }
  save(folder + "/tone.rgb", tone); save(folder + "/shape.rgb", shape); save(folder + "/when.rgb", when);
  // A map from above, to check the plan with.
  vector<uint8_t> chart((size_t)1024 * 1024 * 3); int q = n / 1024; if (!q) return;
  for (int j = 0; j < 1024; j++) for (int i = 0; i < 1024; i++) { size_t s = l.at(i * q, (1023 - j) * q); float h = l.h[s], light = clamp01(.5f + .012f * (l.h[s + 2] - l.h[s]) * 2 / l.cell * 15); uint8_t *o = &chart[3 * (j * 1024 + i)]; if (h < .3f) o[0] = 20, o[1] = 50, o[2] = 90 + (int)max(-60.f, h); else o[0] = eight(light * (.3f + h / 5000)), o[1] = eight(light * .8f), o[2] = eight(light * (.3f + h / 5000)); }
  save(folder + "/chart.rgb", chart);
}

// ---- Clouds
struct Volume {
  int n; vector<float> v;
  float at(float x, float y, float z) const { x -= floorf(x); y -= floorf(y); z -= floorf(z); x *= n; y *= n; z *= n; int i = (int)x, j = (int)y, k = (int)z; float a = x - i, b = y - j, c = z - k; i %= n; j %= n; k %= n; int p = (i + 1) % n, q = (j + 1) % n, r = (k + 1) % n;
    auto g = [&](int i, int j, int k) { return v[((size_t)k * n + j) * n + i]; };
    return mix(mix(mix(g(i, j, k), g(p, j, k), a), mix(g(i, q, k), g(p, q, k), a), b), mix(mix(g(i, j, r), g(p, j, r), a), mix(g(i, q, r), g(p, q, r), a), b), c); }
};
// Billows: how near the closest of scattered points is, over three sizes.
float billow(float x, float y, float z, int cells, int seed) {
  x *= cells; y *= cells; z *= cells; int i = (int)floorf(x), j = (int)floorf(y), k = (int)floorf(z); float best = 9;
  for (int c = k - 1; c <= k + 1; c++) for (int b = j - 1; b <= j + 1; b++) for (int a = i - 1; a <= i + 1; a++) { auto w = [&](int v) { return ((v % cells) + cells) % cells; }; uint32_t r = hashed(w(a) + seed * 131, w(b), w(c)); float dx = a + (r & 1023) / 1023.f - x, dy = b + (r >> 10 & 1023) / 1023.f - y, dz = c + (r >> 20 & 1023) / 1023.f - z; best = min(best, dx * dx + dy * dy + dz * dz); }
  return 1 - min(1.f, sqrtf(best));
}
void bakeClouds(const string &folder) {
  Volume big{ 128, vector<float>(128 * 128 * 128) }, small{ 64, vector<float>(64 * 64 * 64) };
  for (Volume *v : { &big, &small }) {
    #pragma omp parallel for
    for (int k = 0; k < v->n; k++) for (int j = 0; j < v->n; j++) for (int i = 0; i < v->n; i++) { float x = (i + .5f) / v->n, y = (j + .5f) / v->n, z = (k + .5f) / v->n; int c = v == &big ? 4 : 5, s = v == &big ? 1 : 7; v->v[((size_t)k * v->n + j) * v->n + i] = .60f * billow(x, y, z, c, s) + .27f * billow(x, y, z, 2 * c + 1, s + 1) + .13f * billow(x, y, z, 4 * c + 1, s + 2); }
  }
  // Each heap stands on a flat base. The great ones are far out over the sea and
  // behind the range, and small ones drift nearer and higher.
  struct Heap { float x, y, r, top, base; }; vector<Heap> heaps;
  const float floorOf = 1900;
  auto add = [&](float az, float r, float size, float top, float base) { heaps.push_back({ r * sinf(az * pi / 180), r * cosf(az * pi / 180), size, top, base }); };
  for (int i = 0; i < 2600; i++) {
    float az = 360 * chance(i, 1, 21) - 180, r = 15000 + 74000 * sqrtf(chance(i, 2, 21)), luck = chance(i, 3, 21), x = r * sinf(az * pi / 180), y = r * cosf(az * pi / 180);
    // They gather in banks, with open sky in between.
    bool close = r < 36000; float bank = fbm(x / 21000 + 5, y / 21000, 3, 23); if (bank < (close ? .20f : .02f)) continue;
    float size = (close ? 1100 : 2000) + (close ? 800 : 3400) * luck * luck; add(az, r, size, (close ? 500 : 900) + .75f * size * (.7f + .8f * chance(i, 4, 21)), close ? 3000 : floorOf);
  }
  const float towers[][4] = { { 38, 46000, 7600, 14600 }, { 48, 50000, 6600, 11000 }, { 29, 52000, 6000, 9400 }, { 31, 66000, 6400, 6600 }, { 55, 64000, 5600, 5200 }, { 22, 70000, 6600, 6000 }, { 66, 66000, 6600, 8200 }, { 76, 70000, 5600, 5200 }, { -25, 41000, 6600, 14200 }, { -35, 44000, 6400, 12600 }, { -13, 54000, 5600, 7800 }, { -4, 60000, 5200, 6000 }, { -62, 46000, 7200, 13600 }, { -74, 56000, 5400, 7000 }, { -98, 47000, 7000, 13000 }, { 103, 50000, 7000, 13400 }, { 128, 62000, 5600, 6400 }, { 152, 48000, 7000, 13400 }, { -150, 56000, 6400, 8800 }, { -126, 60000, 5400, 6400 } };
  for (auto &t : towers) {
    add(t[0], t[1], t[2], t[3], floorOf); int s = (int)t[0]; float ux = sinf(t[0] * pi / 180), uy = cosf(t[0] * pi / 180);
    for (int i = 0; i < 16; i++) { float side = (2 * chance(i, s, 31) - 1) * 2.1f, size = t[2] * (.34f + .42f * chance(i, s, 33)), into = t[2] * (chance(i, s, 32) - .5f) * 1.6f; heaps.push_back({ t[1] * ux + side * t[2] * uy + into * ux, t[1] * uy - side * t[2] * ux + into * uy, size, t[3] * (.22f + .55f * chance(i, s, 34)) * (1 - .28f * fabsf(side)) , floorOf }); }
  }
  const float side = 2000; const int grid = 110; vector<vector<int>> near(grid * grid);
  for (size_t i = 0; i < heaps.size(); i++) { Heap &h = heaps[i]; float reach = 1.5f * h.r; for (int b = (int)((h.y - reach) / side) + grid / 2; b <= (int)((h.y + reach) / side) + grid / 2; b++) for (int a = (int)((h.x - reach) / side) + grid / 2; a <= (int)((h.x + reach) / side) + grid / 2; a++) if (a >= 0 && b >= 0 && a < grid && b < grid) near[b * grid + a].push_back((int)i); }
  auto thick = [&](float x, float y, float z, bool rough) {
    if (z < floorOf || z > 17800) return 0.f; int a = (int)(x / side) + grid / 2, b = (int)(y / side) + grid / 2; if (a < 0 || b < 0 || a >= grid || b >= grid) return 0.f;
    // Heaps melt into each other.
    float full = 0, foot = 0, least = 9000;
    for (int i : near[b * grid + a]) { const Heap &p = heaps[i]; float h = z - p.base; if (h < 0) continue; float dx = (x - p.x) / p.r, dy = (y - p.y) / p.r, up = h / p.top, d2 = dx * dx + dy * dy; if (d2 > 2.2f || up > 1.3f) continue; float wide = 1 - .42f * step01(.15f, 1, up), q = max(0.f, 1.25f - sqrtf(d2 / (wide * wide) + up * up)); full += q * q * q; foot = max(foot, step01(0, .06f * p.r, h)); least = min(least, p.r); }
    if (full <= 0) return 0.f; full = cbrtf(full) - .25f;
    // Small heaps are made of smaller billows.
    float fine = least < 1950 ? .55f : 1, shape = big.at(x / (15000 * fine), y / (15000 * fine), z / (15000 * fine)) * .60f + big.at(x / (5600 * fine) + .3f, y / (5600 * fine), z / (5600 * fine)) * .40f, v = full * (fine < 1 ? .80f : .95f) + (fine < 1 ? 1.25f : 1.15f) * (shape - .60f);
    if (v < -.02f) return 0.f;
    if (!rough) v -= (.17f * (1 - small.at(x / (2300 * fine), y / (2300 * fine), z / (2300 * fine))) + .09f * (1 - small.at(x / (760 * fine), y / (760 * fine), z / (760 * fine)))) * clamp01(1 - 1.2f * v);
    return clamp01(5.5f * v) * foot * (fine < 1 ? .0075f : .0050f);
  };
  const int W = 4096, H = 384; const float high = 30 * pi / 180, low = -1 * pi / 180; vector<uint8_t> A((size_t)W * H * 3), B((size_t)W * H * 3);
  #pragma omp parallel for schedule(dynamic, 8)
  for (int w = 0; w < W; w++) for (int v = 0; v < H; v++) {
    float az = ((w + .5f) / W - .5f) * 2 * pi, el = low + (high - low) * (v + .5f) / H, ux = sinf(az) * cosf(el), uy = cosf(az) * cosf(el), uz = sinf(el), sa = sinf(az), ca = cosf(az);
    // Left, right, up, down, towards the eye and away from it.
    const float toward[6][3] = { { -ca, sa, .12f }, { ca, -sa, .12f }, { 0, 0, 1 }, { -sa * .3f, -ca * .3f, -1 }, { -sa, -ca, .25f }, { sa, ca, .25f } };
    float through = 1, lit[6] = { 0 }, r = max(9000.f, uz > .001f ? (floorOf - eyeHeight) / uz : 9000); r += 120 * chance(w, v, 3);
    while (r < 95000 && through > .012f) {
      float z = eyeHeight + r * uz + r * r * cosf(el) * cosf(el) / 14600000.f, x = r * ux, y = r * uy; if (z > 17800) break;
      float d = thick(x, y, z, true), stride = max(70.f, r * .0035f);
      if (d <= 0) { r += 1.9f * stride; continue; }
      d = thick(x, y, z, false);
      if (d > 0) {
        float stop = 1 - expf(-d * stride);
        for (int k = 0; k < 6; k++) { float sum = 0, s = 90; for (int i = 0; i < 6; i++) { float t = s * (i ? .8f : .5f); sum += thick(x + t * toward[k][0], y + t * toward[k][1], z + t * toward[k][2], i > 1) * s * .8f; s *= 1.85f; }
          // Light is scattered many times in there, so it gets deeper than one ray would.
          float l = .46f * expf(-.8f * sum) + .32f * expf(-.20f * sum) + .22f * expf(-.045f * sum); lit[k] += through * stop * l * (1 - .40f * expf(-sum * 2 - d * 900)); }
        through *= 1 - stop;
      }
      r += stride;
    }
    float cover = 1 - through, q = cover > .004f ? 1 / cover : 0; size_t o = 3 * ((size_t)(H - 1 - v) * W + w);
    A[o] = eight(cover / .988f); A[o + 1] = eight(lit[0] * q); A[o + 2] = eight(lit[1] * q); B[o] = eight(lit[2] * q); B[o + 1] = eight(lit[4] * q); B[o + 2] = eight(lit[5] * q);
  }
  save(folder + "/cloudA.rgb", A); save(folder + "/cloudB.rgb", B);
}
int main(int count, char **word) {
  string folder = word[1]; bool all = count < 3, hills = all, land = all, look = all, clouds = all; for (int i = 2; i < count; i++) { hills |= !strcmp(word[i], "hills"); land |= !strcmp(word[i], "land"); look |= !strcmp(word[i], "look"); clouds |= !strcmp(word[i], "clouds"); }
  if (hills || land) bakeLand(folder, hills); if (look) lookAround(folder); if (clouds) bakeClouds(folder);
}
