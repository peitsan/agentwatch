// AgentWatch Android — v0.1 α scaffold — see RFC 001 §7.3
//
// NowTab.kt
// 当前 session 列表占位。

package dev.agentwatch.app.ui.home

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp

@Composable
fun NowTab(
    onOpenSession: (String) -> Unit,
    onOpenApproval: (String) -> Unit
) {
    Column(
        modifier = Modifier
            .fillMaxSize()
            .padding(24.dp),
        verticalArrangement = Arrangement.Center,
        horizontalAlignment = Alignment.CenterHorizontally
    ) {
        Text("No active session", style = MaterialTheme.typography.titleMedium)
        Text(
            "启动 Daemon 端 Coding Agent 后，会话会自动出现在这里。",
            style = MaterialTheme.typography.bodySmall
        )
    }
}
