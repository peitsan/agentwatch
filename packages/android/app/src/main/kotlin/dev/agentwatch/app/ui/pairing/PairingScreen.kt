// AgentWatch Android — v0.1 α scaffold — see RFC 001 §7.3
//
// PairingScreen.kt
// 配对：CameraX 扫码 + 6 位 SAS。

package dev.agentwatch.app.ui.pairing

import androidx.camera.view.PreviewView
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel

@Composable
fun PairingScreen(
    onPaired: () -> Unit,
    viewModel: PairingViewModel = viewModel()
) {
    val state by viewModel.state.collectAsStateWithLifecycle()
    if (state is PairingState.Paired) {
        // v0.1 α：直接跳转占位
        onPaired()
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(24.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp)
    ) {
        Text(
            text = "Pair Companion",
            style = MaterialTheme.typography.titleLarge
        )
        Text(
            text = "在 Daemon 终端输入 `agentwatch pair` 即可看到二维码。",
            style = MaterialTheme.typography.bodySmall
        )

        // CameraX 预览占位（v0.1 α：仅渲染 PreviewView，不挂 Analyzer）
        AndroidView(
            modifier = Modifier
                .fillMaxWidth()
                .height(240.dp),
            factory = { ctx ->
                PreviewView(ctx).apply {
                    scaleType = PreviewView.ScaleType.FILL_CENTER
                }
            }
        )

        Text("6 位安全码 (SAS)", style = MaterialTheme.typography.titleMedium)

        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(8.dp)
        ) {
            repeat(6) { idx ->
                OutlinedTextField(
                    value = viewModel.sasDigits[idx],
                    onValueChange = { viewModel.onDigitChanged(idx, it) },
                    modifier = Modifier.weight(1f),
                    singleLine = true,
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.NumberPassword)
                )
            }
        }

        Spacer(Modifier.height(8.dp))

        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            Button(
                modifier = Modifier.weight(1f),
                onClick = { viewModel.verify() }
            ) { Text("Verify SAS") }

            OutlinedButton(
                modifier = Modifier.weight(1f),
                onClick = { viewModel.reset() }
            ) { Text("Reset") }
        }

        Text(
            text = state.message(),
            style = MaterialTheme.typography.bodySmall
        )
    }
}

private fun PairingState.message(): String = when (this) {
    PairingState.Idle -> ""
    PairingState.Scanning -> "Scanning…"
    PairingState.Verifying -> "Verifying…"
    PairingState.Paired -> "Paired"
    is PairingState.Failed -> "Error: $reason"
}
