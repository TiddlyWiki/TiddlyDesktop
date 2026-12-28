plugins { id("com.android.application") }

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
        versionCode = 1
        // One version for all systems. A release sets it before it builds
        versionName = Regex("\"version\": *\"([^\"]+)\"").find(rootProject.projectDir.resolve("../app/package.json").readText())!!.groupValues[1]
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
