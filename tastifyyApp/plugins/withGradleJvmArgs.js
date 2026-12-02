const { withGradleProperties, AndroidConfig } = require("expo/config-plugins");

/**
 * Ensures prebuilt android/gradle.properties allocates sufficient JVM heap and
 * Metaspace so parallel Gradle release builds and lintVitalAnalyzeRelease do
 * not exhaust the default 512 MiB Metaspace limit.
 */
module.exports = function withGradleJvmArgs(config) {
  return withGradleProperties(config, (modConfig) => {
    const { updateAndroidBuildProperty } = AndroidConfig.BuildProperties;

    updateAndroidBuildProperty(
      modConfig.modResults,
      "org.gradle.jvmargs",
      "-Xmx4096m -XX:MaxMetaspaceSize=1536m -XX:+HeapDumpOnOutOfMemoryError -Dfile.encoding=UTF-8"
    );
    updateAndroidBuildProperty(modConfig.modResults, "org.gradle.parallel", "true");
    updateAndroidBuildProperty(modConfig.modResults, "org.gradle.caching", "true");

    return modConfig;
  });
};
