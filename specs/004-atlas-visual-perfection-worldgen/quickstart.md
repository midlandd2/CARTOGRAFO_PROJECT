# Quickstart Verification (`004`)

```powershell
node --test tests/js/*.test.mjs
cargo test
cargo build --release
```
Then launch `target/release/cartografo.exe --port 3199` and verify zoomed-in screenshots (200%) of generated worlds and ships/bridges/towers in Chromium.
