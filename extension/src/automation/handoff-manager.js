export async function handleBackgroundMessage(message) {
  if (message?.type === 'DISPATCH_WEB_AI') {
    return dispatchToWebTab(message.payload);
  }
  if (message?.type === 'OPEN_AI_TAB') {
    return focusOrOpenTab(message.payload?.url);
  }
  throw new Error(`Unknown message type: ${message?.type}`);
}

async function focusOrOpenTab(url) {
  if (!url) throw new Error('Missing URL');
  let targetTab = null;
  try {
    const origin = new URL(url).origin;
    const tabs = await chrome.tabs.query({ url: `${origin}/*` });
    targetTab = tabs[0] || null;
  } catch {
    targetTab = null;
  }

  if (!targetTab) {
    targetTab = await chrome.tabs.create({ url, active: true });
    return { openedNew: true, tabId: targetTab.id };
  }
  await chrome.tabs.update(targetTab.id, { active: true });
  if (targetTab.windowId != null) {
    await chrome.windows.update(targetTab.windowId, { focused: true }).catch(() => {});
  }
  return { openedNew: false, tabId: targetTab.id };
}

async function dispatchToWebTab({ providerId, url, prompt }) {
  const tabInfo = await focusOrOpenTab(url);
  return {
    mode: 'manual_assist',
    providerId,
    preparedPrompt: prompt,
    reason: tabInfo.openedNew
      ? 'Opened AI tab. Copy the prepared prompt, paste it, and save the response below to continue.'
      : 'Switched to existing AI tab. Copy the prepared prompt, paste it, and save the response below to continue.'
  };
}
