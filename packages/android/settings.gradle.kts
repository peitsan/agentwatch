// AgentWatch Android — v0.1 α scaffold — see RFC 001 §7.3
//
// settings.gradle.kts
// rootProject + 唯一 :app 子模块。
// pluginManagement / dependencyResolutionManagement 集中管理仓库，避免散落各 build 文件。

pluginManagement {
    repositories {
        gradlePluginPortal()
        google()
        mavenCentral()
    }
}

dependencyResolutionManagement {
    repositoriesMode.set(RepositoriesMode.FAIL_ON_PROJECT_REPOS)
    repositories {
        google()
        mavenCentral()
    }
}

rootProject.name = "AgentWatch"
include(":app")
