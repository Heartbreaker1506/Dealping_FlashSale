const gradioRuntime = {
  loadClient: async () => import("@gradio/client"),
};

/**
 * Lấy HuggingFace Token miễn phí từ env để ưu tiên hàng đợi ZeroGPU / HF Spaces
 */
function resolveHfToken() {
  return (
    process.env.HF_TOKEN ||
    process.env.HUGGINGFACE_TOKEN ||
    process.env.HF_API_TOKEN ||
    ""
  ).trim();
}

function buildGradioConnectOptions() {
  const token = resolveHfToken();
  return token ? { token } : undefined;
}

function withTimeout(promise, ms, label) {
  let timer;
  return Promise.race([
    promise,
    new Promise((_, reject) => {
      timer = setTimeout(
        () => reject(new Error(`${label} vượt quá ${Math.round(ms / 1000)}s chờ phản hồi`)),
        ms
      );
    }),
  ]).finally(() => clearTimeout(timer));
}

async function connectGradioSpace(spaceUrl, { timeoutMs = 20000, label = spaceUrl } = {}) {
  const { Client, handle_file } = await gradioRuntime.loadClient();
  const connectOpts = buildGradioConnectOptions();
  const app = await withTimeout(
    Client.connect(spaceUrl, connectOpts),
    timeoutMs,
    `Kết nối HuggingFace ${label}`
  );
  return { app, Client, handle_file, hfToken: connectOpts?.token || "" };
}

module.exports = {
  gradioRuntime,
  resolveHfToken,
  buildGradioConnectOptions,
  withTimeout,
  connectGradioSpace,
};
