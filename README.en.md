# Felixo AI Core

![Felixo AI Core: stop switching AIs, start orchestrating. Next to it, the app's canvas with three agents, a web page and a poster.](docs/divulgacao/pecas/banner-readme-en.webp)

Teams of AI agents for any field, starting with code and Notion tasks, on a canvas, with the AI accounts you already have.

> **Stop switching AIs. Start orchestrating.**

**Product page:** [aicore.felixo.com.br](https://aicore.felixo.com.br/en/)

![On the Felixo AI Core canvas, two agents are created and connected, and one of them answers a request](./docs/midia/canvas.gif)

<sub>Demo in the real app (interface in Portuguese); the agent's reply is scripted, with no AI account.</sub>

Felixo AI Core is a desktop app that puts the command-line AI tools you already use (Claude, Codex, Gemini and others) into blocks on a visual canvas. Each agent is a block, and blocks can share context with each other, with files and with notes.

## See it working

**Several agents at once.** Each in its own block, with the answer showing up live.

![Three agents, Claude, Gemini and Codex, working side by side on the canvas, connected to a note with the brief.](docs/divulgacao/pecas/animacao-agentes.webp)

**The agent asks, you decide.** A page only opens on the canvas after your click.

![An agent asks to open a page; the person clicks to open it as a web page block and the site appears.](docs/divulgacao/pecas/animacao-pagina.webp)

**Images on the canvas.** Describe it, see the price first, and confirm.

![The person describes a poster, confirms the price, and the generated image becomes a block on the canvas.](docs/divulgacao/pecas/animacao-imagem.webp)

**Nothing is written without you seeing it.** The agent proposes the text of a note, and you accept or refuse.

![An agent proposes the text of a note in the write requests panel; the person accepts and the text goes into the note.](docs/divulgacao/pecas/animacao-escrita.webp)

These are screens from the real app, in Portuguese. The project and the agents' answers are samples.

## For people who don't program

- **Systems:** Windows, macOS 13 or newer, and Linux.
- **Before you open it:** install at least one of the CLIs (`claude`, `codex` or `gemini`) and sign in to your own account in it, on your computer. The app uses the CLIs you already have.
- **Download:** the [Releases page](https://github.com/Felipe-Alcantara/Felixo-AI-Core/releases) has an installer for each system. Once installed, the app checks for updates and installs them when you close it (on Linux, use the AppImage for this).
- **macOS:** the installers are not signed yet, so the first opening is blocked. The steps are in the [user guide](./docs/guias/GUIA-USUARIO.md#2-instalação-por-sistema-operacional) (in Portuguese).
- **Roadmap:** [docs/projeto/ROADMAP.md](./docs/projeto/ROADMAP.md) (in Portuguese).

The developer documentation (setup, tests, architecture) is in Portuguese for now: see [README.md](./README.md).

Felixo AI Core is part of the FelixoVerse ecosystem.
