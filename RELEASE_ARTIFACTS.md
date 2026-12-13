# Release Artifacts — Typing Thalaiva

**Commit:** `303f37d` (`main`)  
**GitHub Actions Run:** `#71` (`49087498624`) — https://github.com/nishanthkv-dev/Typing-App/actions/runs/49087498624

| Artifact | Size | Verification |
| :--- | :--- | :--- |
| `TypingThalaiva-Signed-Release-AAB` (`app-release.aab`) | `4.63 MB` (`4,853,656` bytes) | **PASS** — `jarsigner -verify` (`jar verified.`), `SHA256: F3812ED84E2276EB92FA86662C3F045AC04350480C62CD678695716BAE431CCA`, Signer `SHA1: 73:F6:1D:56:11:19:4D:76:E9:8D:34:A0:89:9D:70:1A:BF:CC:8E:33` |
| `TypingThalaiva-Mobile-Builds` (`TypingThalaiva-OTG-Mobile.apk`, `TypingThalaiva-Mobile.aab`) | `12.36 MB` | **PASS** — Debug APK & AAB uploaded in Run `#71` |

**Important CI Note:** Add `GOOGLE_SERVICES_JSON` to GitHub Secrets and re-run `buildRelease=true` before Internal Testing upload so `com.google.gms.google-services` is bundled into `app-release.aab`.
