// AgentWatch Android — v0.1 α scaffold — see RFC 001 §7.3
//
// SettingsTab.kt
// 设置：风险偏好、生物识别、Push、退出。

package dev.agentwatch.app.ui.home

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Button
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import dev.agentwatch.app.shared.RiskTier

@Composable
fun SettingsTab(onUnpair: () -> Unit) {
    var risk by remember { mutableStateOf(RiskTier.Medium) }
    var biometric by remember { mutableStateOf(true) }
    var push by remember { mutableStateOf(true) }

    Column(
        modifier = Modifier
            .fillMaxWidth()
            .padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        Text("Risk Policy", style = MaterialTheme.typography.titleMedium)
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text("Default: ${risk.displayName}", modifier = Modifier.weight(1f))
            Switch(checked = risk.ordinal >= RiskTier.High.ordinal, onCheckedChange = {
                risk = if (it) RiskTier.High else RiskTier.Low
            })
        }
        HorizontalDivider()
        Text("Security", style = MaterialTheme.typography.titleMedium)
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text("Require biometric for high tier", modifier = Modifier.weight(1f))
            Switch(checked = biometric, onCheckedChange = { biometric = it })
        }
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text("Push notifications (FCM)", modifier = Modifier.weight(1f))
            Switch(checked = push, onCheckedChange = { push = it })
        }
        HorizontalDivider()
        Text("About", style = MaterialTheme.typography.titleMedium)
        Text("v0.1 α", style = MaterialTheme.typography.bodySmall)
        Text("dev.agentwatch.app", style = MaterialTheme.typography.bodySmall)
        HorizontalDivider()
        Button(onClick = onUnpair) {
            Text("Unpair Device")
        }
    }
}
