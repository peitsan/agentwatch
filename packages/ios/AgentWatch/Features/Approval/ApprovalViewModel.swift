// AgentWatch iOS — v0.1 α scaffold — see RFC 001 §7.2
//
// ApprovalViewModel.swift
// 审批响应：Allow / Deny / Always Allow。
// v0.1 α 占位，真实 Ed25519 签名走 DecisionSigner。

import Foundation
import Observation

enum ApprovalResponse: String, Sendable, Codable {
    case allow
    case deny
    case alwaysAllow
}

@MainActor
@Observable
final class ApprovalViewModel {
    let decisionID: String
    private(set) var agentName: String = "—"
    private(set) var risk: RiskTier = .medium
    private(set) var command: String = "echo \"v0.1 α placeholder\""
    private(set) var impact: String = "无文件变更。"

    private let relay: RelayClient
    private let signer: DecisionSigner

    init(
        decisionID: String,
        relay: RelayClient = RelayClient(),
        signer: DecisionSigner = DecisionSigner()
    ) {
        self.decisionID = decisionID
        self.relay = relay
        self.signer = signer
    }

    func respond(_ response: ApprovalResponse) async {
        // v0.1 α：留签名+回传接口
        // v0.2: let sig = try signer.sign(decision: decisionID, response: response)
        //        try await relay.send(decision: response, signature: sig)
        fatalError("not implemented in v0.1 α")
    }
}
