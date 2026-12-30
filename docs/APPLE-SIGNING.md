# Apple signing for Anamnesis

Only the publisher needs an Apple Developer Program membership. The person installing the DMG on the Mac mini needs neither a developer account nor a signing key.

## 1. Enrol with Apple

1. Turn on two-factor authentication for your Apple Account.
2. Go to [Apple Developer Program enrolment](https://developer.apple.com/programs/enroll/). Choose **Individual** if you publish in your own legal name. Choose **Organization** for an eligible legal entity with authority to enter agreements and the organisation details Apple requires.
3. Complete identity verification, accept Apple's agreement and pay the fee directly to Apple. Apple lists US$99 per membership year, with local pricing where available.
4. Wait until your membership is active. Find your Team ID under **Membership details** in [your developer account](https://developer.apple.com/account/).

## 2. Get a Developer ID Application certificate

On the Mac that will sign the release, check **Keychain Access → My Certificates**. If a valid **Developer ID Application** identity already has its private key, reuse it.

1. Open **Keychain Access** using Spotlight. In the menu bar choose **Keychain Access → Certificate Assistant → Request a Certificate From a Certificate Authority**.
2. Enter your email and a name for the key, leave the CA email blank and save the request to disk outside this repository. [Apple's certificate request instructions](https://developer.apple.com/help/account/certificates/create-a-certificate-signing-request)
3. As Account Holder, open [Certificates, Identifiers & Profiles](https://developer.apple.com/account/resources/certificates/list). Click **+** and choose **Developer ID Application**. Upload the request. This is the certificate type for distributing this app and disk image directly. [Apple's Developer ID instructions](https://developer.apple.com/help/account/certificates/create-developer-id-certificates)
4. Download the certificate, open it on the same Mac and check that the entry in **My Certificates** expands to show a private key. Keep an encrypted backup of the signing identity in a secure location.

Keep Apple passwords, certificate exports and private keys out of chat, Git, build logs and the archive SSD.

## 3. Authorise the notary service locally

Create an [app-specific password](https://support.apple.com/en-us/102654) in your Apple Account. On the publisher's Mac, run the command below. Use the interactive prompts for your Apple Account, Team ID and app-specific password. If asked for an API key path, press Return to use the Apple Account method.

```sh
xcrun notarytool store-credentials Anamnesis
```

This profile stays in the publisher's Keychain. Anamnesis does not ask the recipient for it. To use an existing profile, set `ANAMNESIS_NOTARY_PROFILE` to its name. Use `APPLE_TEAM_ID` to choose between teams.

## 4. Sign and check the installer

With the [development prerequisites](DEVELOPMENT.md) installed, run these commands from the project root.

```sh
npm ci
npm run signing:check
npm run dmg:signed
```

The check looks for a valid signing identity and authenticates with Apple's notary service. The build signs Restic and Anamnesis with hardened runtime and secure timestamps. It sends the app in a ZIP to Apple, attaches the accepted ticket to the app, then signs and submits the DMG. Apple receives the software being distributed. The package uses the built app and the Applications shortcut, with no user archive or account data.

The final checks verify the DMG, both tickets, the signed app inside the mounted image, and Gatekeeper acceptance. Only then does the script write the DMG and checksum into `.artifacts/signed/<version>/`. A repeat build stops if that output folder exists. Move the previous output aside first.

```sh
npm run signing:verify -- .artifacts/signed/0.2.2/Anamnesis_0.2.2_aarch64.dmg
(cd .artifacts/signed/0.2.2 && shasum -a 256 -c SHA256SUMS.txt)
```

If Apple rejects a submission, use its submission ID to retrieve the diagnostic log privately.

```sh
xcrun notarytool log SUBMISSION_ID --keychain-profile Anamnesis
```

A timeout can leave a submission processing on Apple's servers. Check `xcrun notarytool history --keychain-profile Anamnesis` before retrying. Never ship an intermediate ZIP, development DMG or failed build. [Apple's notarisation guide](https://developer.apple.com/documentation/security/notarizing-macos-software-before-distribution)

## 5. Test the recipient's experience

Download the exact final DMG with Safari on a different Mac or a fresh account. Check the checksum, open the image, drag Anamnesis to Applications, eject the image and open the installed app. Confirm that the developer is identified. Stop if macOS says the developer cannot be verified, the app is damaged or malware was detected. Standard first-open confirmation and permissions for external drives and background items can still appear. [Apple's first-open guidance](https://support.apple.com/en-us/102445)

## Optional GitHub signing

For an automated tag release, use a protected **macos-signing** environment in [GitHub Actions](https://github.com/JxmesMaherry/Anamnesis/settings/environments). Restrict it to reviewed release tags and main. Require reviewer approval where available. Only use this path if you want a hosted runner to handle your signing identity. Local distribution above requires no GitHub signing secrets.

| Environment secret | Value |
| --- | --- |
| `APPLE_TEAM_ID` | The ten-character team identifier on the certificate |
| `APPLE_CERTIFICATE` | Base64 of a password-protected Developer ID Application .p12 export including the private key |
| `APPLE_CERTIFICATE_PASSWORD` | Password for the .p12 export |
| `APPLE_API_KEY_BASE64` | Base64 of a team App Store Connect API private key (.p8) authorised for notarisation |
| `APPLE_API_KEY_ID` | Key ID from App Store Connect |
| `APPLE_API_ISSUER` | Issuer ID for the team key |

Base64 is an encoding. Treat the encoded data as secret. The isolated signing job uses a temporary keychain and deletes the imported credentials when it exits. The build and publish jobs receive no Apple credentials. [GitHub's macOS signing guide](https://docs.github.com/en/actions/how-tos/deploy/deploy-to-third-party-platforms/sign-xcode-applications) · [Release workflow](RELEASE.md)
