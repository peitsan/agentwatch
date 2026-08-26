// AgentWatch Android — v0.1 α scaffold — see RFC 001 §7.3
//
// HistoryTab.kt
// 历史 session 列表占位。

package dev.agentwatch.app.ui.home

import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp

@Composable
fun HistoryTab() {
    LazyColumn(modifier = Modifier.fillMaxSize().padding(16.dp)) {
        item {
            Text("Today", style = MaterialTheme.typography.titleMedium)
        }
        items(emptyList<String>()) { entry ->
            Text(entry, style = MaterialTheme.typography.bodySmall)
        }
        item {
            Text(
                "No history yet",
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
        }
    }
}
