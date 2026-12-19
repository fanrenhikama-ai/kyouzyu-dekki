chrome.action.onClicked.addListener(async (tab) => {
  if (!tab?.id) return;

  const streamId = await chrome.tabCapture.getMediaStreamId({
    targetTabId: tab.id
  });

  const url = new URL(chrome.runtime.getURL("deck.html"));
  url.searchParams.set("streamId", streamId);

  await chrome.windows.create({
      resizable: false,
    url: url.toString(),
    type: "popup",
    width: 720,
    height: 460,
    focused: true
  });
});
