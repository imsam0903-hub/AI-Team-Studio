# AI Team Studio - Multi-AI Side Panel

Open-source AI workflow management Chrome extension (Manifest V3, v1.4.1) for **ChatGPT**, **Gemini**, **Claude**, and **Ollama**. Build, customize, and manage multi-AI workflows directly from your browser side panel.

- **Homepage**: https://imsam0903-hub.github.io/AI-Team-Studio/
- **Privacy Policy**: https://imsam0903-hub.github.io/AI-Team-Studio/privacy.html
- **Repository**: https://github.com/imsam0903-hub/AI-Team-Studio

## Features

- **Multi-AI Workflow Studio**: Compose and run multi-step workflows across ChatGPT (`chatgpt.com`), Google Gemini (`gemini.google.com`), Anthropic Claude (`claude.ai`), and local Ollama (`localhost:11434`).
- **Side Panel Workspace**: Run workflows, edit prompts, manage projects, compare AI outputs, and view history without leaving your active tab.
- **10 Languages Built In**: Supports Korean (`ko`), English (`en`), Japanese (`ja`), Chinese (`zh_CN`), German (`de`), Spanish (`es`), French (`fr`), Portuguese (`pt_BR`), Romanian (`ro`), and Vietnamese (`vi`).
- **Themes**: Choose light, dark, or follow your system; your selection is saved locally.
- **Local-First Storage**: Workflows, projects, and history are stored locally in your browser via `chrome.storage` and IndexedDB (`idb-store.js`), with export support via Chrome `downloads`.

## Repository Structure

```text
AI-Team-Studio/
├── docs/                     # GitHub Pages homepage & privacy policy
│   ├── index.html
│   ├── privacy.html
│   └── .nojekyll
├── extension/                # Chrome extension source files (Manifest V3)
│   ├── manifest.json
│   ├── sidepanel.html
│   ├── src/
│   ├── styles/
│   ├── _locales/
│   └── icons/
├── .gitignore
├── LICENSE
├── README.md
├── THIRD_PARTY_NOTICES.md
└── PUBLISH_KO.md
```

## Local Installation (Developer Mode)

1. Download `AI-Team-Studio-v1.4.1-open-source.zip` (or clone this repository).
2. Open Chrome and go to `chrome://extensions/`.
3. Enable **Developer mode** in the top-right corner.
4. Click **Load unpacked** and select the `extension/` folder.

To update an existing unpacked installation without changing its ID or storage, back up and replace files in its existing folder, then reload it. Do not remove and re-add the extension or point Chrome at a new folder.

## License

This project is licensed under the MIT License. See [LICENSE](LICENSE) for details.
