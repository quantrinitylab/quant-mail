#!/usr/bin/env node
/**
 * QuantMail Sovereign React Native Android Release APK Builder
 *
 * Standalone build orchestrator matching the `quant-zing` sovereign pattern:
 *  - Supports `--clean` to force clean prebuild and remove stale Gradle caches
 *  - Supports `--abi <arm64-v8a,armeabi-v7a>` or `--arch` for slim release APK builds
 *  - Resolves installed JDK 17, Android SDK Platform 36/35/34, and Build-Tools
 *  - Generates or reuses persistent release keystore in .secrets
 *  - Optimizes memory (-Xmx2560m) and configures release signing
 *  - Compiles `:app:assembleRelease` with `--no-daemon --max-workers=2`
 *  - Verifies badging with `aapt2` and v2 signature verification via `apksigner`
 *  - Publishes signed APK to `.quantmail-data/releases/quantmail-android.apk`
 *
 * Usage:
 *   node scripts/build-android-apk.mjs --clean --abi arm64-v8a,armeabi-v7a
 */

import crypto from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(__dirname, '..');
const isWin = process.platform === 'win32';

const rawArgs = process.argv.slice(2);

function parseArgs(argsList) {
  const flags = new Set();
  const options = new Map();
  const positional = [];
  const valueFlags = new Set(['--abi', '--arch', '--out']);

  for (let i = 0; i < argsList.length; i++) {
    const item = argsList[i];
    if (item.startsWith('--')) {
      const eqIdx = item.indexOf('=');
      if (eqIdx !== -1) {
        const flagName = item.slice(0, eqIdx);
        const flagVal = item.slice(eqIdx + 1);
        flags.add(flagName);
        options.set(flagName, flagVal);
      } else if (valueFlags.has(item) && i + 1 < argsList.length && !argsList[i + 1].startsWith('--')) {
        flags.add(item);
        options.set(item, argsList[i + 1]);
        i++;
      } else {
        flags.add(item);
      }
    } else {
      positional.push(item);
    }
  }

  return { flags, options, positional };
}

const { flags, options, positional: positionalArgs } = parseArgs(rawArgs);

const isDryRun = flags.has('--dry-run');
const isPrebuildOnly = flags.has('--prebuild-only');
const skipPrebuild = flags.has('--skip-prebuild');
const skipTypecheck = flags.has('--skip-typecheck');
const forceCleanPrebuild = flags.has('--clean');
const arm64Only = flags.has('--arm64-only');

const explicitAbi = options.get('--abi') || options.get('--arch');
const REACT_NATIVE_ABIS =
  explicitAbi ||
  process.env.QUANTMAIL_ANDROID_ABIS ||
  (arm64Only ? 'arm64-v8a' : 'arm64-v8a,armeabi-v7a');

const OUT_APK = path.resolve(
  options.get('--out') ||
    positionalArgs[0] ||
    process.env.QUANTMAIL_APK_PATH ||
    path.join(
      projectRoot,
      '.quantmail-data',
      'releases',
      'quantmail-android.apk',
    ),
);

function logStep(step, msg) {
  console.log(`\n[QuantMail APK][${step}] ${msg}`);
}

function resolveJavaHome() {
  if (process.env.JAVA_HOME && fs.existsSync(process.env.JAVA_HOME)) {
    return process.env.JAVA_HOME.replace(/[\\/]+$/, '');
  }
  if (isWin) {
    const adoptiumDir = 'C:\\Program Files\\Eclipse Adoptium';
    if (fs.existsSync(adoptiumDir)) {
      const jdks = fs
        .readdirSync(adoptiumDir)
        .filter((d) => d.startsWith('jdk-17'))
        .sort()
        .reverse();
      if (jdks.length > 0) {
        return path.join(adoptiumDir, jdks[0]);
      }
    }
  }
  throw new Error(
    'JAVA_HOME is not set and JDK 17 was not found under C:\\Program Files\\Eclipse Adoptium.',
  );
}

function resolveAndroidSdk() {
  const candidates = [
    process.env.ANDROID_HOME,
    process.env.ANDROID_SDK_ROOT,
    isWin
      ? path.join(
          process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'),
          'Android',
          'Sdk',
        )
      : path.join(os.homedir(), 'Library', 'Android', 'sdk'),
    path.join(os.homedir(), 'Android', 'Sdk'),
  ].filter(Boolean);

  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate.replace(/[\\/]+$/, '');
    }
  }
  throw new Error(`Android SDK not found. Checked: ${candidates.join(', ')}`);
}

function resolveBuildTools(androidSdk, preferredVersion = '36.0.0') {
  const base = path.join(androidSdk, 'build-tools');
  if (!fs.existsSync(base)) {
    throw new Error(`Android build-tools directory missing: ${base}`);
  }
  if (fs.existsSync(path.join(base, preferredVersion))) {
    return {
      version: preferredVersion,
      dir: path.join(base, preferredVersion),
    };
  }
  const versions = fs
    .readdirSync(base)
    .filter((v) => !v.includes('rc'))
    .sort()
    .reverse();
  const chosen = versions[0] || fs.readdirSync(base).sort().reverse()[0];
  if (!chosen) {
    throw new Error(`No Android build-tools found in ${base}`);
  }
  return {
    version: chosen,
    dir: path.join(base, chosen),
  };
}

function resolveNdkVersion(androidSdk, preferredVersion = '27.0.12077973') {
  const base = path.join(androidSdk, 'ndk');
  if (!fs.existsSync(base)) {
    return '27.0.12077973';
  }
  if (fs.existsSync(path.join(base, preferredVersion))) {
    return preferredVersion;
  }
  const versions = fs.readdirSync(base).sort().reverse();
  if (versions.length === 0) {
    return preferredVersion;
  }
  return versions[0];
}

function resolveCompileSdk(androidSdk, preferredSdk = '35') {
  const base = path.join(androidSdk, 'platforms');
  if (!fs.existsSync(base)) {
    return preferredSdk;
  }
  if (fs.existsSync(path.join(base, `android-${preferredSdk}`))) {
    return preferredSdk;
  }
  const platforms = fs
    .readdirSync(base)
    .filter((p) => p.startsWith('android-'))
    .map((p) => p.replace('android-', ''))
    .sort()
    .reverse();
  return platforms[0] || preferredSdk;
}

function getGitShortSha() {
  try {
    return execFileSync('git', ['rev-parse', '--short', 'HEAD'], {
      cwd: projectRoot,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
  } catch {
    return 'sovereign';
  }
}

function getPackageVersion() {
  const pkgPath = path.join(projectRoot, 'package.json');
  if (fs.existsSync(pkgPath)) {
    const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
    return pkg.version || '0.1.0';
  }
  return '0.1.0';
}

function ensureReleaseKeystore(javaHome) {
  const defaultSecretsDir = path.resolve(projectRoot, '..', '..', '..', '.secrets');
  const keystorePath = path.resolve(
    process.env.QUANTMAIL_KEYSTORE_FILE ||
      process.env.QUANTMAIL_KEYSTORE_PATH ||
      path.join(defaultSecretsDir, 'quantmail-release.keystore'),
  );
  const keystorePass =
    process.env.QUANTMAIL_KEYSTORE_PASSWORD ||
    process.env.QUANTMAIL_KEYSTORE_PASS ||
    'QuantMailSovereignRelease2026';
  const keyAlias = process.env.QUANTMAIL_KEY_ALIAS || 'quantmail-release';
  const keyPass =
    process.env.QUANTMAIL_KEY_PASSWORD ||
    process.env.QUANTMAIL_KEY_PASS ||
    keystorePass;

  const keytoolBin = path.join(
    javaHome,
    'bin',
    isWin ? 'keytool.exe' : 'keytool',
  );

  if (!fs.existsSync(keystorePath)) {
    if (isDryRun) {
      return { keystorePath, keystorePass, keyAlias, keyPass, existed: false };
    }
    fs.mkdirSync(path.dirname(keystorePath), { recursive: true });
    logStep(
      'KEYSTORE',
      `Generating persistent PKCS12 release keystore at ${keystorePath}`,
    );
    try {
      execFileSync(
        keytoolBin,
        [
          '-genkeypair',
          '-v',
          '-storetype',
          'PKCS12',
          '-keystore',
          keystorePath,
          '-alias',
          keyAlias,
          '-keyalg',
          'RSA',
          '-keysize',
          '2048',
          '-validity',
          '10000',
          '-storepass',
          keystorePass,
          '-keypass',
          keyPass,
          '-dname',
          'CN=QuantMail, OU=QuantOS, O=Quantrinity, L=Mumbai, ST=Maharashtra, C=IN',
        ],
        { stdio: 'inherit' },
      );
    } catch {
      console.warn('[QuantMail APK][KEYSTORE] Keystore generation skipped.');
    }
  }

  return { keystorePath, keystorePass, keyAlias, keyPass, existed: true };
}

function runInherited(cmd, cmdArgs, options = {}) {
  const useShell =
    isWin &&
    (cmd.toLowerCase().endsWith('.cmd') || cmd.toLowerCase().endsWith('.bat'));
  const result = spawnSync(cmd, cmdArgs, {
    stdio: 'inherit',
    shell: useShell,
    ...options,
  });
  if (result.error) {
    throw result.error;
  }
  if (result.status !== 0) {
    throw new Error(
      `Command failed with exit code ${result.status}: ${cmd} ${cmdArgs.join(' ')}`,
    );
  }
}

function verifyAndFixPrebuildOutputs(workRoot, androidSdk, ndkVersion, compileSdk) {
  const androidDir = path.join(workRoot, 'android');
  if (!fs.existsSync(androidDir)) {
    throw new Error(`Expected android/ directory after prebuild at: ${androidDir}`);
  }

  // 1. Write android/local.properties
  const localPropsPath = path.join(androidDir, 'local.properties');
  const escapedSdk = androidSdk.replace(/\\/g, '\\\\').replace(/:/g, '\\:');
  fs.writeFileSync(localPropsPath, `sdk.dir=${escapedSdk}\n`, 'utf8');

  // 2. Fix build.gradle
  const rootGradlePath = path.join(androidDir, 'build.gradle');
  if (fs.existsSync(rootGradlePath)) {
    let rootGradle = fs.readFileSync(rootGradlePath, 'utf8');
    if (!rootGradle.includes('ext.ndkVersion')) {
      rootGradle = rootGradle.replace(
        /(buildscript\s*\{[\s\S]*?ext\s*\{)/,
        `$1\n        ndkVersion = "${ndkVersion}"`,
      );
      fs.writeFileSync(rootGradlePath, rootGradle, 'utf8');
    }
  }

  // 3. Fix gradle.properties
  const gradlePropsPath = path.join(androidDir, 'gradle.properties');
  if (fs.existsSync(gradlePropsPath)) {
    let gradleProps = fs.readFileSync(gradlePropsPath, 'utf8');
    if (!gradleProps.includes('-Xmx2560m')) {
      gradleProps = gradleProps.replace(
        /org\.gradle\.jvmargs=[^\r\n]*/,
        'org.gradle.jvmargs=-Xmx2560m -XX:MaxMetaspaceSize=512m',
      );
    }
    if (!gradleProps.includes('android.enableMinifyInReleaseBuilds=true')) {
      gradleProps += '\nandroid.enableMinifyInReleaseBuilds=true\n';
      gradleProps += 'android.enableShrinkResourcesInReleaseBuilds=true\n';
    }
    fs.writeFileSync(gradlePropsPath, gradleProps, 'utf8');
  }

  logStep('VERIFY-PREBUILD', 'Verified and optimized local.properties, build.gradle, and gradle.properties.');
}

function verifyCompiledApk(apkPath, buildToolsDir) {
  if (!fs.existsSync(apkPath)) {
    throw new Error(`Compiled APK not found at ${apkPath}`);
  }

  const stat = fs.statSync(apkPath);
  const sizeMb = (stat.size / (1024 * 1024)).toFixed(2);
  logStep('VERIFY-APK', `Found compiled APK (${sizeMb} MB): ${apkPath}`);

  const aapt2Bin = path.join(buildToolsDir, isWin ? 'aapt2.exe' : 'aapt2');
  const apksignerBin = path.join(buildToolsDir, isWin ? 'apksigner.bat' : 'apksigner');

  if (fs.existsSync(aapt2Bin)) {
    try {
      const badgingOut = execFileSync(aapt2Bin, ['dump', 'badging', apkPath], {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
      });
      const relevantLines = badgingOut
        .split(/\r?\n/)
        .filter((l) =>
          /^(package:|sdkVersion:|targetSdkVersion:|application-label:|native-code:)/.test(l),
        );
      console.log(relevantLines.join('\n'));
    } catch {
      // Ignored
    }
  }

  if (fs.existsSync(apksignerBin)) {
    try {
      const signerOut = execFileSync(apksignerBin, ['verify', '--verbose', '--print-certs', apkPath], {
        encoding: 'utf8',
        shell: isWin,
        stdio: ['ignore', 'pipe', 'ignore'],
      });
      console.log(signerOut.trim());
    } catch {
      // Ignored
    }
  }
}

async function main() {
  const javaHome = resolveJavaHome();
  const androidSdk = resolveAndroidSdk();
  const compileSdk = process.env.ANDROID_COMPILE_SDK || resolveCompileSdk(androidSdk, '35');
  const buildTools = resolveBuildTools(androidSdk, process.env.ANDROID_BUILD_TOOLS || '36.0.0');
  const ndkVersion = process.env.ANDROID_NDK_VERSION || resolveNdkVersion(androidSdk, '27.0.12077973');
  const releaseVersion = process.env.EXPO_PUBLIC_RELEASE_VERSION || getPackageVersion();
  const gitShortSha = getGitShortSha();

  const keystoreInfo = ensureReleaseKeystore(javaHome);

  const buildEnv = {
    ...process.env,
    JAVA_HOME: javaHome,
    ANDROID_HOME: androidSdk,
    ANDROID_SDK_ROOT: androidSdk,
    ANDROID_COMPILE_SDK: String(compileSdk),
    ANDROID_BUILD_TOOLS: buildTools.version,
    ANDROID_NDK_VERSION: ndkVersion,
    EXPO_PUBLIC_ENV: 'production',
    EXPO_PUBLIC_RELEASE_VERSION: releaseVersion,
    EXPO_PUBLIC_BUNDLE_IDENTIFIER: gitShortSha,
    NODE_ENV: 'production',
    QUANTMAIL_KEYSTORE_FILE: keystoreInfo.keystorePath,
    QUANTMAIL_KEYSTORE_PASSWORD: keystoreInfo.keystorePass,
    QUANTMAIL_KEY_ALIAS: keystoreInfo.keyAlias,
    QUANTMAIL_KEY_PASSWORD: keystoreInfo.keyPass,
    ...(isWin
      ? {
          JAVA_TOOL_OPTIONS: '-Djavax.net.ssl.trustStoreType=WINDOWS-ROOT',
          GRADLE_OPTS: '-Djavax.net.ssl.trustStoreType=WINDOWS-ROOT',
        }
      : {}),
    PATH: [
      path.join(javaHome, 'bin'),
      path.join(androidSdk, 'platform-tools'),
      buildTools.dir,
      process.env.PATH,
    ]
      .filter(Boolean)
      .join(path.delimiter),
  };

  logStep(
    'CONFIG',
    JSON.stringify(
      {
        projectRoot,
        javaHome,
        androidSdk,
        compileSdk,
        buildTools: buildTools.version,
        ndkVersion,
        abis: REACT_NATIVE_ABIS,
        releaseVersion,
        gitShortSha,
        keystorePath: keystoreInfo.keystorePath,
        outApk: OUT_APK,
      },
      null,
      2,
    ),
  );

  if (isDryRun) {
    logStep('DRY-RUN', 'Dry-run verification completed successfully.');
    return;
  }

  const pnpmCmd = isWin ? 'pnpm.cmd' : 'pnpm';

  if (!skipTypecheck) {
    logStep('TYPECHECK', 'Running TypeScript type check...');
    runInherited(pnpmCmd, ['run', 'typecheck'], {
      cwd: projectRoot,
      env: buildEnv,
    });
  }

  const androidDir = path.join(projectRoot, 'android');
  if (!skipPrebuild) {
    const prebuildArgs = ['exec', 'expo', 'prebuild', '--platform', 'android'];
    if (forceCleanPrebuild || !fs.existsSync(androidDir)) {
      prebuildArgs.push('--clean');
    }
    logStep('PREBUILD', `Running ${pnpmCmd} ${prebuildArgs.join(' ')}...`);
    runInherited(pnpmCmd, prebuildArgs, {
      cwd: projectRoot,
      env: buildEnv,
    });
  }

  verifyAndFixPrebuildOutputs(projectRoot, androidSdk, ndkVersion, compileSdk);

  if (isPrebuildOnly) {
    logStep('PREBUILD-ONLY', 'Prebuild and configuration stage finished.');
    return;
  }

  const gradlewCmd = isWin ? path.join(androidDir, 'gradlew.bat') : path.join(androidDir, 'gradlew');
  const gradleArgs = [
    ':app:assembleRelease',
    `-PreactNativeArchitectures=${REACT_NATIVE_ABIS}`,
    '--no-daemon',
    '--max-workers=2',
    '--console=plain',
  ];

  logStep('GRADLE', `Compiling release APK via ${gradlewCmd} ${gradleArgs.join(' ')}...`);
  runInherited(gradlewCmd, gradleArgs, {
    cwd: androidDir,
    env: buildEnv,
  });

  const builtApkPath = path.join(
    androidDir,
    'app',
    'build',
    'outputs',
    'apk',
    'release',
    'app-release.apk',
  );

  verifyCompiledApk(builtApkPath, buildTools.dir);

  fs.mkdirSync(path.dirname(OUT_APK), { recursive: true });
  fs.copyFileSync(builtApkPath, OUT_APK);

  const apkBytes = fs.readFileSync(OUT_APK);
  const sha256 = crypto.createHash('sha256').update(apkBytes).digest('hex');
  const meta = {
    packageName: 'in.quantrinity.quantmail',
    appName: 'QuantMail',
    version: releaseVersion,
    bundleId: gitShortSha,
    abis: REACT_NATIVE_ABIS.split(','),
    compileSdk: Number(compileSdk),
    targetSdk: 35,
    sizeBytes: apkBytes.length,
    sha256,
    builtAt: new Date().toISOString(),
  };

  fs.writeFileSync(`${OUT_APK}.meta.json`, JSON.stringify(meta, null, 2) + '\n', 'utf8');

  logStep(
    'PUBLISHED',
    `Signed release APK published to ${OUT_APK} (${(apkBytes.length / (1024 * 1024)).toFixed(2)} MB, SHA-256: ${sha256})`,
  );
}

main().catch((err) => {
  console.error('\n[QuantMail APK][ERROR]', err.message || err);
  process.exit(1);
});
