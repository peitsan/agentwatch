// AgentWatch iOS — v0.1 α scaffold — see RFC 001 §7.2
//
// RiskTier.swift
// 风险等级枚举。跨端共享：iOS Swift / Android Kotlin / TS 保持一致序列化。

import Foundation
import SwiftUI

public enum RiskTier: String, Codable, Sendable, CaseIterable, Identifiable {
    case low
    case medium
    case high
    case critical

    public var id: String { rawValue }

    public var displayName: String {
        switch self {
        case .low:      return "Low"
        case .medium:   return "Medium"
        case .high:     return "High"
        case .critical: return "Critical"
        }
    }

    public var sortOrder: Int {
        switch self {
        case .low:      return 0
        case .medium:   return 1
        case .high:     return 2
        case .critical: return 3
        }
    }
}
