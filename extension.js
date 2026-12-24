const vscode = require('vscode');
const { run } = require('./agent');

let controller;

function activate(context) {
  const out = vscode.window.createOutputChannel('Auto Dev');
  const log = m => out.appendLine(`[${new Date().toLocaleTimeString()}] ${m}`);
  const cfg = () => vscode.workspace.getConfiguration('autodev');

  // A custom key is tied to its address, so it is never sent anywhere else.
  const secretName = (provider, baseUrl) => `autodev.${provider}${provider === 'custom' ? '.' + baseUrl : ''}`;
  const DEFAULT_MODEL = { gemini: 'gemini-3.8-flash', claude: 'claude-sonnet-5-6',
    openai: '', nemotron: 'nvidia/nemotron-3-ultra-550b-a55b', custom: '' };

  async function setKey() {
    const provider = await vscode.window.showQuickPick(Object.keys(DEFAULT_MODEL),
      { placeHolder: 'Which AI? ("custom" = any OpenAI-compatible API)', ignoreFocusOut: true });
    if (!provider) return;
    let baseUrl = cfg().get('customBaseUrl');
    if (provider === 'custom') {
      baseUrl = await vscode.window.showInputBox({ prompt: 'API base URL', value: baseUrl || 'https://openrouter.ai/api/v1', ignoreFocusOut: true });
      if (!baseUrl) return;
      baseUrl = baseUrl.trim();
    }
    const model = await vscode.window.showInputBox({ prompt: `Model ID for ${provider} (copy it from the provider's website)`,
      value: DEFAULT_MODEL[provider], ignoreFocusOut: true });
    if (!model) return;
    const key = await vscode.window.showInputBox({ prompt: `Paste your ${provider} API key`, password: true, ignoreFocusOut: true });
    if (!key) return;
    await context.secrets.store(secretName(provider, baseUrl), key.trim());
    const save = (name, value) => cfg().update(name, value, vscode.ConfigurationTarget.Global);
    await save('provider', provider);
    await save('model', model.trim());
    if (provider === 'custom') await save('customBaseUrl', baseUrl);
    vscode.window.showInformationMessage(`Auto Dev: ${provider} (${model.trim()}) saved.`);
  }

  async function start() {
    if (controller) return vscode.window.showWarningMessage('Auto Dev is already running.');
    const folder = vscode.workspace.workspaceFolders?.[0];
    if (!folder) return vscode.window.showErrorMessage('Open your project folder first.');
    const c = cfg();
    const provider = c.get('provider');
    const baseUrl = c.get('customBaseUrl'), model = c.get('model') || DEFAULT_MODEL[provider];
    const apiKey = await context.secrets.get(secretName(provider, baseUrl));
    if (!apiKey || !model) return vscode.window.showErrorMessage('Run "Auto Dev: Set AI Model and API Key" first.');
    const goal = await vscode.window.showInputBox({ prompt: 'What should I build?', ignoreFocusOut: true });
    if (!goal) return;
    if (controller) return;
    controller = new AbortController();
    out.show();
    try {
      await run(folder.uri.fsPath, goal, {
        provider, apiKey, model, baseUrl,
        branch: c.get('branch'), maxSteps: c.get('maxSteps'),
        minutesBetweenSteps: c.get('minutesBetweenSteps'), autoPush: c.get('autoPush')
      }, log, controller.signal);
      vscode.window.showInformationMessage('Auto Dev finished.');
    } catch (e) {
      const msg = controller.signal.aborted ? 'Stopped.' : e.message;
      log(msg);
      vscode.window.showWarningMessage(`Auto Dev: ${msg}`);
    } finally {
      controller = undefined;
    }
  }

  context.subscriptions.push(out,
    vscode.commands.registerCommand('autodev.setKey', setKey),
    vscode.commands.registerCommand('autodev.start', start),
    vscode.commands.registerCommand('autodev.stop', () => controller?.abort()));
}

function deactivate() { controller?.abort(); }
module.exports = { activate, deactivate };
