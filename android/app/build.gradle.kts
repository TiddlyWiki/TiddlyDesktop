plugins { id("com.android.application") }

// One version for all systems. A release sets it before it builds
val version = Regex("\"version\": *\"([^\"]+)\"").find(rootProject.projectDir.resolve("../app/package.json").readText())!!.groupValues[1]

// What Android compares: it has to grow, or the phone keeps the old one. 0.1.0-preview.24 is 100024, and 0.1.0 is 100999, as it comes after its previews
fun numberOf(version: String): Int {
    val (major, minor, patch, preview) = Regex("(\\d+)\\.(\\d+)\\.(\\d+)(?:-\\D*(\\d+))?.*").matchEntire(version)!!.destructured
    return ((major.toInt() * 100 + minor.toInt()) * 100 + patch.toInt()) * 1000 + if (preview.isEmpty()) 999 else minOf(preview.toInt(), 998)
}

val prepared = layout.buildDirectory.dir("prepared")

android {
    namespace = "com.tiddlywiki.tiddlydesktop"
    compileSdk = 36
    buildToolsVersion = "37.0.0"
    defaultConfig {
        // An id of its own, so that it can be installed beside the preview
        applicationId = "com.tiddlywiki.tiddlydesktop.quicksilver"
        minSdk = 24
        targetSdk = 36
        versionCode = numberOf(version)
        versionName = version
    }
    // The key of the project, if there is one, see release.yml. Then each version can be installed over the one before. A debug build has a key that its computer has made up
    val secret = { name: String -> providers.environmentVariable("ANDROID_$name").orNull }
    secret("KEYSTORE_FILE")?.let { keys ->
        signingConfigs.create("project") {
            storeFile = file(keys)
            storePassword = secret("KEYSTORE_PASSWORD")
            keyAlias = secret("KEY_ALIAS")
            keyPassword = secret("KEY_PASSWORD")
        }
        buildTypes.getByName("release") { signingConfig = signingConfigs.getByName("project") }
    }
    sourceSets.getByName("main") {
        assets.directories.add(prepared.get().dir("assets").asFile.path)
        res.directories.add(prepared.get().dir("res").asFile.path)
        jniLibs.directories.add(prepared.get().dir("jniLibs").asFile.path)
    }
    // Node is a program, and Android only runs programs that are files of their own
    packaging.jniLibs {
        useLegacyPackaging = true
        keepDebugSymbols.add("**/*.so")
    }
    splits.abi {
        isEnable = true
        reset()
        include("arm64-v8a", "x86_64")
        isUniversalApk = false
    }
    lint.checkReleaseBuilds = false
}

// Node, TiddlyWiki, the plugin and the page scripts, shared with the desktop version
val prepare = tasks.register<Exec>("prepare") {
    val root = rootProject.projectDir
    inputs.files(fileTree(root.resolve("node")), fileTree(root.resolve("page")), fileTree(root.resolve("scripts")), fileTree(root.resolve("../app/src")), fileTree(root.resolve("../app/plugins")), fileTree(root.resolve("../translations")), fileTree(root.resolve("../app/scripts")), root.resolve("../app/package.json"))
    outputs.dir(prepared)
    workingDir = root
    commandLine("node", "scripts/prepare.js", prepared.get().asFile.path, layout.buildDirectory.dir("cache").get().asFile.path)
}
tasks.named("preBuild") { dependsOn(prepare) }
