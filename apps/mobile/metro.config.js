const { getDefaultConfig } = require('expo/metro-config');
const fs = require('fs');
const path = require('path');

const projectRoot = __dirname;
const monorepoRoot = path.resolve(projectRoot, '../..');

const config = getDefaultConfig(projectRoot);
config.watchFolders = [monorepoRoot];
config.resolver.nodeModulesPaths = [
  path.resolve(projectRoot, 'node_modules'),
  path.resolve(monorepoRoot, 'node_modules'),
];

// pnpm links packages into node_modules as Windows junctions, which Metro's file
// map does not follow. When the default lookup fails for a bare specifier, find
// the package with Node's resolver, take its real path (inside node_modules/.pnpm,
// which is crawled via watchFolders) and resolve the request from there.
function splitSpecifier(name) {
  const parts = name.split('/');
  const count = name.startsWith('@') ? 2 : 1;
  return { pkg: parts.slice(0, count).join('/'), sub: parts.slice(count).join('/') };
}

function realPackageRoot(pkg, fromDir) {
  try {
    const manifest = require.resolve(`${pkg}/package.json`, { paths: [fromDir] });
    return fs.realpathSync(path.dirname(manifest));
  } catch {
    return null;
  }
}

config.resolver.resolveRequest = (context, moduleName, platform) => {
  try {
    return context.resolveRequest(context, moduleName, platform);
  } catch (error) {
    const isBare = !moduleName.startsWith('.') && !path.isAbsolute(moduleName);
    if (!isBare) throw error;
    const { pkg, sub } = splitSpecifier(moduleName);
    const fromDir = path.dirname(context.originModulePath);
    const root = realPackageRoot(pkg, fromDir) || realPackageRoot(pkg, projectRoot);
    if (!root) throw error;
    // Resolve from a file inside the package so Metro applies package.json
    // fields and platform extensions (.web.js, .android.js, .ios.js) itself.
    const origin = path.join(root, 'package.json');
    const target = sub ? `./${sub}` : '.';
    return context.resolveRequest({ ...context, originModulePath: origin }, target, platform);
  }
};

// Local web smoke test only (QM_LOCAL_WEB_TEST=1): react-native-web may be linked
// from a checkout outside this repo, so its real location must be watched too.
if (process.env.QM_LOCAL_WEB_TEST === '1') {
  try {
    const rnw = fs.realpathSync(path.join(projectRoot, 'node_modules', 'react-native-web'));
    if (path.relative(monorepoRoot, rnw).startsWith('..')) {
      config.watchFolders.push(path.resolve(rnw, '..', '..'));
    }
  } catch {}
}

// Local web smoke test only: pin react-dom to a React 18 build (QM_REACT_DOM_DIR),
// because this app runs React 18 and react-dom 19 crashes at startup.
const reactDomDir = process.env.QM_REACT_DOM_DIR;
if (reactDomDir) {
  const pinnedRoot = fs.realpathSync(reactDomDir);
  config.watchFolders.push(path.resolve(pinnedRoot, '..'));
  const baseResolve = config.resolver.resolveRequest;
  config.resolver.resolveRequest = (context, moduleName, platform) => {
    if (moduleName === 'react-dom' || moduleName.startsWith('react-dom/')) {
      const sub = moduleName.slice('react-dom'.length);
      const origin = path.join(pinnedRoot, 'package.json');
      return context.resolveRequest({ ...context, originModulePath: origin }, sub ? `.${sub}` : '.', platform);
    }
    return baseResolve(context, moduleName, platform);
  };
}

module.exports = config;
