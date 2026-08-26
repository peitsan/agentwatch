// AgentWatch iOS — v0.1 α scaffold — see RFC 001 §7.2
//
// PushManager.swift
// APNs 注册 + 设备 token 处理 + 静默推送分发。
// v0.1 α：API 完整，函数体 fatalError。
// 真实实现要把 token 经 RelayClient 发回 daemon（secure 通道）。

import Foundation
import UIKit
import UserNotifications

@MainActor
final class PushManager {

    private(set) var deviceTokenHex: String?
    private(set) var lastError: Error?

    init() {}

    /// 请求通知授权（alert/badge/sound）。
    func requestAuthorization() async {
        fatalError("not implemented in v0.1 α")
    }

    /// APNs 注册成功后回调。
    func handleDeviceToken(_ hex: String) {
        deviceTokenHex = hex
    }

    /// APNs 注册失败回调。
    func handleRegistrationError(_ error: Error) {
        lastError = error
    }

    /// 静默推送处理（content-available=1）。
    func handleSilentPush(
        _ userInfo: [AnyHashable: Any],
        completion: @escaping @Sendable (UIBackgroundFetchResult) -> Void
    ) {
        fatalError("not implemented in v0.1 α")
    }
}
