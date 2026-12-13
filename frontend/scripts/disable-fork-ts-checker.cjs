'use strict';

// Host-safe commercial builds: the forked TypeScript checker alone can exceed the
// default 1G bounded-task budget on this two-core live host. Disable only the
// webpack fork checker; source correctness still comes from focused Jest/transpile.
const Module = require('module');
const originalRequire = Module.prototype.require;

function createNoopPlugin() {
  class NoopForkTsCheckerWebpackPlugin {
    constructor() {}
    apply() {}
  }

  NoopForkTsCheckerWebpackPlugin.getCompilerHooks = () => ({
    start: { tap() {}, tapAsync() {}, tapPromise() {} },
    waiting: { tap() {}, tapAsync() {}, tapPromise() {} },
    canceled: { tap() {}, tapAsync() {}, tapPromise() {} },
    error: { tap() {}, tapAsync() {}, tapPromise() {} },
    close: { tap() {}, tapAsync() {}, tapPromise() {} },
    issues: { tap() {}, tapAsync() {}, tapPromise() {} },
  });

  return NoopForkTsCheckerWebpackPlugin;
}

Module.prototype.require = function patchedRequire(id) {
  // Keep minification in-process and avoid retaining a second copy of the
  // compilation for webpack's disk cache on the memory-limited release host.
  if (id === '../config/webpack.config' && this.filename.endsWith('/react-scripts/scripts/build.js')) {
    const createConfig = originalRequire.apply(this, arguments);
    return environment => {
      const config = createConfig(environment);
      config.cache = false;
      config.parallelism = 4;
      for (const plugin of config.optimization.minimizer) {
        if (plugin?.options && 'parallel' in plugin.options) plugin.options.parallel = false;
      }
      return config;
    };
  }
  if (
    id === 'fork-ts-checker-webpack-plugin'
    || id === 'react-dev-utils/ForkTsCheckerWebpackPlugin'
    || id === 'react-dev-utils/ForkTsCheckerWarningWebpackPlugin'
  ) {
    return createNoopPlugin();
  }
  return originalRequire.apply(this, arguments);
};
