export function readPreference(storage: Pick<Storage, "getItem">, name: string) {
  // Both Pages URLs share browser storage, so returning players keep their settings.
  return storage.getItem("montante-" + name) ?? storage.getItem("ashen-vigil-" + name);
}
