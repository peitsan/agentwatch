// swift-tools-version: 5.10
// AgentWatch iOS — v0.1 α scaffold — see RFC 001 §7.2
//
// Package.swift
// 共享代码（AgentWatchKit）以 Swift Package 形式独立编译，
// 既可被 Xcode app 目标引用，也方便后续把跨端共享类型抽到独立仓库。
//
// v0.1 α 约定：
//   - 仅声明 iOS 17+ 一个平台
//   - 不引入任何外部依赖（密码学使用系统 CryptoKit）

import PackageDescription

let package = Package(
    name: "AgentWatchKit",
    platforms: [
        .iOS(.v17)
    ],
    products: [
        .library(
            name: "AgentWatchKit",
            targets: ["AgentWatchKit"]
        )
    ],
    targets: [
        .target(
            name: "AgentWatchKit",
            path: "AgentWatch/Shared",
            resources: []
        ),
        .testTarget(
            name: "AgentWatchKitTests",
            dependencies: ["AgentWatchKit"],
            path: "AgentWatchTests"
        )
    ]
)
