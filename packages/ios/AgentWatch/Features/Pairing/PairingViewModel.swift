// AgentWatch iOS — v0.1 α scaffold — see RFC 001 §7.2
//
// PairingViewModel.swift
// 配对流程状态机。v0.1 α 仅签名 + 占位，真实 QR 解码走 QRScannerView。

import Foundation
import Observation

enum PairingState: Equatable {
    case idle
    case scanning
    case verifying
    case paired
    case failed(String)
}

@MainActor
@Observable
final class PairingViewModel {

    private(set) var state: PairingState = .idle
    private let pairingManager: PairingManager

    init(pairingManager: PairingManager = PairingManager()) {
        self.pairingManager = pairingManager
    }

    /// 视图出现时调用，初始化相机权限请求。
    func start() async {
        state = .scanning
    }

    /// 视图消失时调用，释放相机。
    func stop() {
        if case .scanning = state {
            state = .idle
        }
    }

    /// 收到 QRScannerView 解出的 payload（Daemon 端的 base64-url offer）。
    func handleScannedPayload(_ payload: String) async {
        state = .verifying
        do {
            try await pairingManager.ingestOfferPayload(payload)
        } catch {
            state = .failed(error.localizedDescription)
        }
    }

    /// SAS 是 6 位数字字符串，逐位比对。
    func canVerify(_ sas: String) -> Bool {
        sas.count == 6 && sas.allSatisfy(\.isNumber)
    }

    func verifySAS(_ sas: String) async {
        guard canVerify(sas) else {
            state = .failed("SAS 必须是 6 位数字")
            return
        }
        do {
            try await pairingManager.confirmSAS(sas)
            state = .paired
        } catch {
            state = .failed(error.localizedDescription)
        }
    }

    func reset() async {
        pairingManager.reset()
        state = .idle
    }
}
