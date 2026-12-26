# Local Job Autofill

A privacy-first Chrome extension prototype for reducing the repetitive data entry in Workday job applications. Candidates can maintain one reusable profile, fill supported fields on demand, and spend more of their application time reviewing the role, tailoring experience, and answering employer-specific questions.

**v0.4.0** · Local-only · No backend, external AI calls, or subscriptions · Independent portfolio project

## Why build this?

Applying to multiple jobs often means typing the same contact details, education, employment history, links, and screening answers into different forms. Resume parsing helps, but incomplete or differently structured forms still require repeated manual effort.

The goal is to shorten the application workflow by separating **reusable candidate data** from the information that needs job-specific judgment. Rather than automating the whole application, the extension handles supported repetitive fields and gives control back to the candidate.

| Manual workflow | With Local Job Autofill |
| --- | --- |
| Re-enter contact details and professional links | Load a reviewed profile once per session |
| Add work and education history for each application | Fill recognized fields and add supported missing rows |
| Answer the same verified questions repeatedly | Match saved answers to exact recognized prompts and options |
| Tailor descriptions, review and submit | Still tailor, review and submit manually |

Time savings are a design objective, not a measured result. Employer layouts vary; the prototype is not a bulk application bot.

## Demo

**1. Create the reusable profile.** Enter personal details, work history, education, professional URLs and verified screening answers in the offline profile editor. Save an encrypted file on your device.

![Illustration of the offline profile editor with fictional data](docs/profile-walkthrough.svg)

**2. Fill and review a form.** Unlock the profile in the extension, choose **Fill empty fields**, and click **Autofill current page** on a supported Workday application. Unverified questions remain blank, and the candidate decides what to edit and submit.

![Illustration of an autofilled synthetic application and extension popup](docs/autofill-walkthrough.svg)

The screen illustrations use fictional data. To experience the actual form-matching engine without a job application or installing the extension, download/clone the repository and open [the interactive offline demo](tests/browser-test/fixture.html) directly in a browser. Click **Autofill demo form** to see two work entries, two education entries, links, and known choice answers filled; the test panel shows what the engine checked. Use **Reset demo** to try it again. This demo is a synthetic fixture, not a real employer site.

## What it can do

- Fill recognized text boxes, year/month fields, current-employment checkboxes, radio buttons and native or supported custom single-choice dropdowns.
- Add missing work and education entries and a supported website row, while preserving pre-existing values in fill-empty mode.
- Save LinkedIn and portfolio links, update experience descriptions per session, and reuse exact verified answers with approved option aliases.
- Diagnose unsupported page layouts using a structural report that does not copy applicant values or question text.

## Quick start

1. Clone or download this repository into a permanent local folder.
2. Open `profile-review.html` directly in your browser. Import a fictional sample to explore, or choose **Start blank** for your real details. Export an encrypted JSON to a private local folder outside the repository.
3. Open `chrome://extensions`, enable **Developer mode**, click **Load unpacked**, select `extension/`, and pin the extension.
4. Import a profile through the popup. Clear the fictional sample before testing on real applications.
5. Manually open a supported HTTPS Workday `/apply` page; unlock your reviewed real profile and click **Autofill current page**. Inspect the result before moving to the next page.

Only recognized Workday application routes are supported. The extension never intentionally clicks application Next or Submit, signs in, or uploads a résumé. Always review before continuing.

## Privacy and examples

Profile files can be encrypted locally using AES-256-GCM and PBKDF2-SHA256 (600,000 iterations). Unlocked profiles remain in Chrome session storage until locked or Chrome restarts. The extension uses `activeTab`, `scripting`, and session storage; it has no persistent host permissions. Only matched values are injected into the page. No profile is synced to a server. Keep personal profiles, passphrases, and diagnostics outside the repository. The included .gitignore excludes common personal-data and credential formats by default; it is not a security boundary. Review staged files before committing.

**All sample candidates and their histories are fictional.** Real organization names are used only to illustrate the schema; no example represents a real employee or graduate or implies affiliation.

| Sample | Fictional experience | Fictional education |
| --- | --- | --- |
| `sample-profile.json` — Alex Demo | NVIDIA, Microsoft | University of Washington, Arizona State University |
| `profile-template.json`, `examples/candidate-profile-draft.json` — Riley Sample | Adobe, Microsoft | University of Texas at Austin, University of Michigan |

Email and website examples use reserved `.test` domains; placeholder LinkedIn URLs are not intended to be visited. **Never use these sample identities in actual applications.** Review and verify your own work authorization, sponsorship and voluntary disclosure answers yourself.

## Development and testing

Node.js 22+; no dependencies or server required.

```sh
npm test
node tests/build-fixture.js   # regenerate the self-contained browser demo
```

The 31 automated tests cover encryption, profile validation, exact answer matching, row alignment, synthetic DOM layouts, guarded Add actions, professional links, redacted diagnostics and fictional sample integrity. The offline fixture exercises the actual form engine. Run it manually for a browser-level check; employer-specific live compatibility is not guaranteed.

## Limitations and next steps

- Workday tenants vary. Some search/multiselect controls, dropdowns, embedded frames, and ambiguous rows or questions require manual input.
- When a section is missed, select **Inspect page layout (read-only)** and review the report before sharing. Never publish a report or screenshot containing personal details.
- Some tenant Add buttons use `type=submit`; the prototype neutralizes recognized section-bound Add controls and stops on unexpected submit events. The candidate stays in control throughout.
- Future evaluation: compare manual versus assisted completion time on the same synthetic forms, measure supported-field coverage and incorrect fills, and verify additional tenant layouts. No results are claimed before that evaluation.

This is an independent local prototype, not an official Workday, NVIDIA, Microsoft, Adobe, or university product.
