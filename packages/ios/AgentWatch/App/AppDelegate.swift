// AgentWatch iOS — v0.1 α scaffold — see RFC 001 §7.2
//
// AppDelegate.swift
// APNs 注册 + 设备 token 回调 + 后台远程通知接收。
// v0.1 α 仅占位，真实逻辑（token relay 给 Companion）后续实现。

import UIKit
import UserNotifications

@MainActor
final class AppDelegate: NSObject, UIApplicationDelegate {

    // 远端通知单例，跨场景共享
    let pushManager: PushManager = PushManager()

    func application(
        _ application: UIApplication,
        didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil
    ) -> Bool {
        // 1) 请求通知授权（弹系统对话框）
        // 2) 注册 APNs
        Task { @MainActor in
            await pushManager.requestAuthorization()
            UIApplication.shared.registerForRemoteNotifications()
        }
        return true
    }

    // MARK: - APNs 回调

    func application(
        _ application: UIApplication,
        didRegisterForRemoteNotificationsWithDeviceToken deviceToken: Data
    ) {
        // v0.1 α：把 token hex 打印出来即可
        let hex = deviceToken.map { String(format: "%02x", $0) }.joined()
        pushManager.handleDeviceToken(hex)
    }

    func application(
        _ application: UIApplication,
        didFailToRegisterForRemoteNotificationsWithError error: Error
    ) {
        pushManager.handleRegistrationError(error)
    }

    // 后台 remote-notification 拉取（静默推送）
    func application(
        _ application: UIApplication,
        didReceiveRemoteNotification userInfo: [AnyHashable: Any],
        fetchCompletionHandler completionHandler: @escaping @Sendable (UIBackgroundFetchResult) -> Void
    ) {
        pushManager.handleSilentPush(userInfo, completion: completionHandler)
    }
}
