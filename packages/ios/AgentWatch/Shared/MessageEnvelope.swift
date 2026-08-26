// AgentWatch iOS — v0.1 α scaffold — see RFC 001 §7.2
//
// MessageEnvelope.swift
// 跨端共享的 wire 协议 envelope。结构与 daemon src/shared/protocol.ts 对齐。
// v0.1 α 字段完整，可直接 Codable 编解码。

import Foundation

/// 一条 envelope 对应一次 Companion ↔ Relay ↔ Daemon 的交互。
public struct MessageEnvelope: Codable, Sendable, Equatable, Identifiable {
    public var id: UUID
    public var kind: String
    public var sessionID: String?
    public var decisionID: String?
    public var version: Int
    public var sentAt: Int64         // unix ms
    public var payload: EnvelopePayload
    public var signature: Data?

    public init(
        id: UUID = UUID(),
        kind: String,
        sessionID: String? = nil,
        decisionID: String? = nil,
        version: Int = 1,
        sentAt: Int64 = Int64(Date().timeIntervalSince1970 * 1000),
        payload: EnvelopePayload,
        signature: Data? = nil
    ) {
        self.id = id
        self.kind = kind
        self.sessionID = sessionID
        self.decisionID = decisionID
        self.version = version
        self.sentAt = sentAt
        self.payload = payload
        self.signature = signature
    }
}

/// envelope 体。`kind` 决定实际使用哪个 case。
public enum EnvelopePayload: Codable, Sendable, Equatable {
    case hello(HelloPayload)
    case offer(PairingOfferPayload)
    case pairConfirm(PairConfirmPayload)
    case sessionEvent(SessionEventPayload)
    case approvalRequest(ApprovalRequestPayload)
    case approvalResponse(ApprovalResponsePayload)
    case ping(PingPayload)
    case pong(PongPayload)
    case error(ErrorPayload)

    // 编码字段
    private enum CodingKeys: String, CodingKey { case type, value }
    private enum Kind: String, Codable {
        case hello, offer, pairConfirm, sessionEvent
        case approvalRequest, approvalResponse, ping, pong, error
    }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        let kind = try c.decode(Kind.self, forKey: .type)
        switch kind {
        case .hello:            self = .hello(try c.decode(HelloPayload.self, forKey: .value))
        case .offer:            self = .offer(try c.decode(PairingOfferPayload.self, forKey: .value))
        case .pairConfirm:      self = .pairConfirm(try c.decode(PairConfirmPayload.self, forKey: .value))
        case .sessionEvent:     self = .sessionEvent(try c.decode(SessionEventPayload.self, forKey: .value))
        case .approvalRequest:  self = .approvalRequest(try c.decode(ApprovalRequestPayload.self, forKey: .value))
        case .approvalResponse: self = .approvalResponse(try c.decode(ApprovalResponsePayload.self, forKey: .value))
        case .ping:             self = .ping(try c.decode(PingPayload.self, forKey: .value))
        case .pong:             self = .pong(try c.decode(PongPayload.self, forKey: .value))
        case .error:            self = .error(try c.decode(ErrorPayload.self, forKey: .value))
        }
    }

    public func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        switch self {
        case .hello(let v):            try c.encode(Kind.hello, forKey: .type);            try c.encode(v, forKey: .value)
        case .offer(let v):            try c.encode(Kind.offer, forKey: .type);            try c.encode(v, forKey: .value)
        case .pairConfirm(let v):      try c.encode(Kind.pairConfirm, forKey: .type);      try c.encode(v, forKey: .value)
        case .sessionEvent(let v):     try c.encode(Kind.sessionEvent, forKey: .type);     try c.encode(v, forKey: .value)
        case .approvalRequest(let v):  try c.encode(Kind.approvalRequest, forKey: .type);  try c.encode(v, forKey: .value)
        case .approvalResponse(let v): try c.encode(Kind.approvalResponse, forKey: .type); try c.encode(v, forKey: .value)
        case .ping(let v):             try c.encode(Kind.ping, forKey: .type);             try c.encode(v, forKey: .value)
        case .pong(let v):             try c.encode(Kind.pong, forKey: .type);             try c.encode(v, forKey: .value)
        case .error(let v):            try c.encode(Kind.error, forKey: .type);            try c.encode(v, forKey: .value)
        }
    }
}

// MARK: - 各 payload 类型

public struct HelloPayload: Codable, Sendable, Equatable {
    public var companionName: String
    public var companionVersion: String
    public var apnsToken: String?
}

public struct PairingOfferPayload: Codable, Sendable, Equatable {
    public var sessionID: String
    public var daemonPubKey: String       // base64url
    public var daemonSigningPubKey: String
    public var hostName: String
    public var expiresAt: Int64
}

public struct PairConfirmPayload: Codable, Sendable, Equatable {
    public var sessionID: String
    public var companionPubKey: String
    public var companionSigningPubKey: String
    public var sas: String
}

public struct SessionEventPayload: Codable, Sendable, Equatable {
    public var sessionID: String
    public var event: String              // "output" | "input" | "status" ...
    public var data: String
    public var streamSeq: Int64
}

public struct ApprovalRequestPayload: Codable, Sendable, Equatable {
    public var decisionID: String
    public var sessionID: String
    public var agentName: String
    public var command: String
    public var risk: RiskTier
    public var impact: String?
    public var requestedAt: Int64
}

public struct ApprovalResponsePayload: Codable, Sendable, Equatable {
    public var decisionID: String
    public var response: String           // "allow" | "deny" | "alwaysAllow"
    public var signedAt: Int64
    public var signature: Data
    public var signerPubKey: Data
}

public struct PingPayload: Codable, Sendable, Equatable {
    public var nonce: String
}

public struct PongPayload: Codable, Sendable, Equatable {
    public var nonce: String
    public var serverTime: Int64
}

public struct ErrorPayload: Codable, Sendable, Equatable {
    public var code: String
    public var message: String
}
