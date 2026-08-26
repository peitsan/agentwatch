// AgentWatch iOS — v0.1 α scaffold — see RFC 001 §7.2
//
// PairingView.swift
// 配对视图：相机扫码 + 6 位 SAS 校验。
// v0.1 α 完整可编译，逻辑走 PairingViewModel。

import SwiftUI

struct PairingView: View {
    @State private var viewModel = PairingViewModel()
    @State private var sasDigits: [String] = Array(repeating: "", count: 6)

    var body: some View {
        ScrollView {
            VStack(spacing: 24) {
                header
                qrSection
                sasSection
                actionButtons
                statusSection
            }
            .padding()
        }
        .navigationTitle("Pair Companion")
        .navigationBarTitleDisplayMode(.inline)
        .task { await viewModel.start() }
        .onDisappear { viewModel.stop() }
    }

    // MARK: - 子视图

    private var header: some View {
        VStack(spacing: 8) {
            Image(systemName: "qrcode.viewfinder")
                .resizable()
                .scaledToFit()
                .frame(width: 64, height: 64)
                .foregroundStyle(.tint)
            Text("Scan Daemon QR")
                .font(.title2.bold())
            Text("在 Daemon 终端输入 `agentwatch pair` 即可看到二维码。")
                .font(.footnote)
                .foregroundStyle(.secondary)
                .multilineTextAlignment(.center)
        }
    }

    private var qrSection: some View {
        QRScannerView(
            onScan: { payload in
                Task { await viewModel.handleScannedPayload(payload) }
            }
        )
        .frame(height: 240)
        .clipShape(RoundedRectangle(cornerRadius: 16))
        .overlay {
            RoundedRectangle(cornerRadius: 16)
                .strokeBorder(.tint, lineWidth: 1)
        }
        .accessibilityLabel("QR scanner area")
    }

    private var sasSection: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text("6 位安全码 (SAS)")
                .font(.headline)
            Text("与 Daemon 终端显示的数字逐位比对。")
                .font(.caption)
                .foregroundStyle(.secondary)
            HStack(spacing: 8) {
                ForEach(0..<6, id: \.self) { idx in
                    TextField("•", text: $sasDigits[idx])
                        .textFieldStyle(.roundedBorder)
                        .multilineTextAlignment(.center)
                        .keyboardType(.numberPad)
                        .frame(maxWidth: .infinity)
                        .onChange(of: sasDigits[idx]) { _, new in
                            if new.count > 1 { sasDigits[idx] = String(new.last!) }
                        }
                }
            }
        }
    }

    private var actionButtons: some View {
        HStack {
            Button("Verify SAS") {
                let code = sasDigits.joined()
                Task { await viewModel.verifySAS(code) }
            }
            .buttonStyle(.borderedProminent)
            .disabled(!viewModel.canVerify(sasDigits.joined()))

            Button("Reset", role: .destructive) {
                sasDigits = Array(repeating: "", count: 6)
                Task { await viewModel.reset() }
            }
            .buttonStyle(.bordered)
        }
    }

    @ViewBuilder
    private var statusSection: some View {
        switch viewModel.state {
        case .idle:
            EmptyView()
        case .scanning:
            Label("Scanning…", systemImage: "viewfinder")
                .foregroundStyle(.secondary)
        case .verifying:
            ProgressView("Verifying")
        case .paired:
            Label("Paired", systemImage: "checkmark.seal.fill")
                .foregroundStyle(.green)
        case .failed(let message):
            Label(message, systemImage: "exclamationmark.triangle.fill")
                .foregroundStyle(.red)
        }
    }
}
