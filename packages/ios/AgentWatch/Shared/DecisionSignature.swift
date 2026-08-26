// AgentWatch iOS — v0.1 α scaffold — see RFC 001 §7.2
//
// DecisionSignature.swift
// 审批签名结构。与 Android Kotlin 实现字段一一对应。

import Foundation

public struct DecisionSignature: Codable, Sendable, Equatable {
    public let decisionID: String
    public let response: String
    public let signedAt: Int64
    public let signature: Data
    public let signerPubKey: Data

    public init(
        decisionID: String,
        response: String,
        signedAt: Int64,
        signature: Data,
        signerPubKey: Data
    ) {
        self.decisionID = decisionID
        self.response = response
        self.signedAt = signedAt
        self.signature = signature
        self.signerPubKey = signerPubKey
    }
}
