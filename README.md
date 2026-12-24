# Auto Dev Agent

A VS Code extension. You type a task, the AI you choose writes the code step by step,
and each step is committed and pushed to GitHub.

Works with Gemini, Claude, OpenAI, Nemotron, and any OpenAI-compatible API ("custom").

## 1. What you need
- A computer with [VS Code](https://code.visualstudio.com) 1.95 or newer
- [Git](https://git-scm.com/downloads)
- A [GitHub](https://github.com) account
- One API key from the list below

## 2. Get an API key
You need only one.

| AI | Where to create the key | Steps |
|---|---|---|
| Gemini | https://aistudio.google.com | Sign in, click **Get API key**, then **Create API key** |
| Nemotron | https://build.nvidia.com | Sign in, open a Nemotron model, click **Generate API Key** |
| Claude | https://console.anthropic.com | Sign in, add billing, open **API Keys**, create a key |
| OpenAI | https://platform.openai.com/api-keys | Sign in, add billing, **Create new secret key** |
| Custom (e.g. OpenRouter) | https://openrouter.ai/keys | Sign in, **Create key** |

Copy the key as soon as it is shown. API use is billed separately from chat subscriptions,
and free tiers have limits.

**Never put your key in a file, a commit or a screenshot.**

## 3. Install the extension
1. Download the `.vsix` file from this repository's **Releases** page-->auto-dev-agent-1.0.1.vsix
2. In VS Code press `Ctrl+Shift+P` (`Cmd+Shift+P` on Mac).
3. Choose **Extensions: Install from VSIX** and pick the file.

## 4. Set up your project
1. Create a new repository at https://github.com/new and tick **Add a README**.
2. In VS Code press `Ctrl+Shift+P`, choose **Git: Clone**, paste the repository link and open the folder.
3. Click **Yes, I trust the authors** if asked.

## 5. Add your AI key
1. Press `Ctrl+Shift+P` and run **Auto Dev: Set AI Model and API Key**.
2. Pick the AI.
3. Confirm or type the model ID (copy it from the provider's website).
   For "custom", also enter the API base URL.
4. Paste your key. It is kept in VS Code's secret storage, not in your project.

## 6. Write the prompt
Press `Ctrl+Shift+P`, run **Auto Dev: Start Task** and type what you want.

A good prompt says **what** to build, **which language**, **the features** and **how it should look**.

Examples:
- `Make a calculator web page with HTML, CSS and JavaScript. Add +, -, *, /, a clear button and a dark theme.`
- `Build a to-do app in Python with Flask. Users can add, finish and delete tasks. Save them in SQLite.`
- `Create a portfolio website with home, projects and contact sections. It should work on phones.`

To continue earlier work: `Finish the unchecked steps in TASK.md without redoing completed work.`

## 7. Watch it work
The **Output** panel ("Auto Dev") shows progress and `TASK.md` lists the steps.
Run **Auto Dev: Stop** to stop. When it finishes, refresh your GitHub repository.

## Settings (`Ctrl+,`, search "autodev")
| Setting | Meaning | Default |
|---|---|---|
| `autodev.branch` | Branch to push to | `main` |
| `autodev.maxSteps` | Most steps in one run | 15 |
| `autodev.minutesBetweenSteps` | Wait between steps | 1 |
| `autodev.autoPush` | Push after each commit | on |

## Problems
| Message | Fix |
|---|---|
| API error 503 | The model is busy. Wait, or pick another model. |
| API error 429 | You hit a usage limit. Wait, or check your plan. |
| API error 401 or 403 | Wrong or blocked key. Set it again. |
| API error 404 | Wrong model ID. Copy it from the provider's website. |
| You have uncommitted changes | Commit your changes first. |
| Push failed | Run `git pull`, then `git push` in the terminal. |

## Know this
- It works only while VS Code is open and the computer is awake.
- It does not run or test the code it writes. Check it before using it.
- Your project's tracked files are sent to the AI provider you choose.

## Credits
Built with help from AI (Claude).
