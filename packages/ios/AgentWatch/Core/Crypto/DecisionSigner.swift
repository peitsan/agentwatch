// AgentWatch iOS — v0.1 α scaffold — see RFC 001 §7.2
//
// DecisionSigner.swift
// Ed25519 签 / 验签审批决策。
// v0.1 α：函数签名完整，函数体 fatalError。
// 私钥从 KeychainStore 读取（kSecAttrAccessibleWhenUnlockedThisDeviceOnly）。

import Foundation
import CryptoKit

struct SignedDecision: Codable, Sendable, Equatable {
    let decisionID: String
    let response: String   // "allow" | "deny" | "alwaysAllow"
    let signedAt: Int64
    let signature: Data
    let signerPubKey: Data
}

struct DecisionSigner {

    enum SignerError: Error, LocalizedError {
        case keyMissing
        case keychainFailure
        case malformedSignature

        var errorDescription: String? {
            switch self {
            case .keyMissing:        return "Signing key not found in keychain"
            case .keychainFailure:   return "Keychain operation failed"
            case .malformedSignature: return "Signature malformed"
            }
        }
    }

    private let keychain: KeychainStore
    private let keyTag: String = "dev.agentwatch.decision.signing"

    init(keychain: KeychainStore = KeychainStore()) {
        self.keychain = keychain
    }

    /// 用本地 Ed25519 私钥对 (decisionID, response, signedAt) 签名。
    func sign(
        decisionID: String,
        response: ApprovalResponse,
        signedAt: Int64 = Int64(Date().timeIntervalSince1970 * 1000)
    ) throws -> SignedDecision {
        fatalError("not implemented in v0.1 α")
    }

    /// 验签对端签名（通常用于 audit log 验证）。
    func verify(_ signed: SignedDecision) throws -> Bool {
        fatalError("not implemented in v0.1 α")
    }
}
