export async function handleBackgroundMessage(message) {
  if (message?.type === 'DISPATCH_WEB_AI') {
    return dispatchToWebTab(message.payload);
  }
  throw new Error(`Unknown message type: ${message?.type}`);
}

async function dispatchToWebTab({ providerId, url, prompt }) {
  let targetTab = null;
  try {
    const tabs = await chrome.tabs.query({ url: `${new URL(url).origin}/*` });
    targetTab = tabs[0] || null;
  } catch {
    targetTab = null;
  }

  if (!targetTab) {
    targetTab = await chrome.tabs.create({ url, active: true });
    return {
      mode: 'manual_assist',
      providerId,
      preparedPrompt: prompt,
      reason: 'Opened AI tab. Sign in if needed and paste the prepared prompt.'
    };
  }
  await chrome.tabs.update(targetTab.id, { active: true });
  return {
    mode: 'manual_assist',
    providerId,
    preparedPrompt: prompt,
    reason: 'Switched to active AI tab. Respecting platform Terms of Service via assisted handoff.'
  };
}
