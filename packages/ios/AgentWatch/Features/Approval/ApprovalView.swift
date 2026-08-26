// AgentWatch iOS — v0.1 α scaffold — see RFC 001 §7.2
//
// ApprovalView.swift
// 审批视图：命令预览 + 风险等级 + Allow/Deny/Always Allow。

import SwiftUI

struct ApprovalView: View {
    @State private var viewModel: ApprovalViewModel

    init(decisionID: String) {
        _viewModel = State(initialValue: ApprovalViewModel(decisionID: decisionID))
    }

    var body: some View {
        Form {
            Section {
                LabeledContent("Decision ID") {
                    Text(viewModel.decisionID)
                        .font(.caption.monospaced())
                        .lineLimit(1)
                        .truncationMode(.middle)
                }
                LabeledContent("Agent") { Text(viewModel.agentName) }
                LabeledContent("Risk") {
                    RiskBadge(tier: viewModel.risk)
                }
            }

            Section("Command Preview") {
                Text(viewModel.command)
                    .font(.system(.footnote, design: .monospaced))
                    .frame(maxWidth: .infinity, alignment: .leading)
            }

            Section("Impact") {
                Text(viewModel.impact)
                    .font(.footnote)
                    .foregroundStyle(.secondary)
            }

            Section {
                Button {
                    Task { await viewModel.respond(.allow) }
                } label: {
                    Label("Allow", systemImage: "checkmark.circle.fill")
                }
                .buttonStyle(.borderedProminent)
                .tint(.green)

                Button {
                    Task { await viewModel.respond(.alwaysAllow) }
                } label: {
                    Label("Always Allow", systemImage: "checkmark.shield.fill")
                }
                .buttonStyle(.bordered)
                .tint(.blue)

                Button(role: .destructive) {
                    Task { await viewModel.respond(.deny) }
                } label: {
                    Label("Deny", systemImage: "xmark.octagon.fill")
                }
                .buttonStyle(.bordered)
            }
        }
        .navigationTitle("Approval")
    }
}

/// 风险等级徽章。
struct RiskBadge: View {
    let tier: RiskTier

    var body: some View {
        Text(tier.displayName)
            .font(.caption.bold())
            .padding(.horizontal, 8)
            .padding(.vertical, 4)
            .background(color.opacity(0.2), in: Capsule())
            .foregroundStyle(color)
    }

    private var color: Color {
        switch tier {
        case .low: return .green
        case .medium: return .yellow
        case .high: return .orange
        case .critical: return .red
        }
    }
}
