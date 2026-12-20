// 云服务初始化（WorkBuddy Cloud Service）
// endpoint / publishableKey 来自云服务开通时的 publicConfig；不含任何写入密钥。
// 小程序侧只读：写入由 GitHub Actions 刷新链通过 RPC + SNAP_WRITE_KEY 完成。
const { createMiniProgramWorkBuddyCloud } = require('@tencent-ai/workbuddy-cloud-sdk/miniprogram');
const { createDiagnosticWx } = require('./workbuddy-cloud-diagnostics');

const publicConfig = {
  endpoint: 'https://504203a64fed468995aae82fa220fd1f.app.workbuddy.host',
  publishableKey: 'wbpk_CMiXDLlwFLju2kVp6IRiJ9_VGfXLk9SBSYsIlZrTFIQOjUzXjFmmDIr'
};

let client = null;

function getCloud() {
  if (!client) {
    client = createMiniProgramWorkBuddyCloud({
      endpoint: publicConfig.endpoint,
      publishableKey: publicConfig.publishableKey,
      wx: createDiagnosticWx(wx)
    });
  }
  return client;
}

module.exports = { getCloud: getCloud, publicConfig: publicConfig };
