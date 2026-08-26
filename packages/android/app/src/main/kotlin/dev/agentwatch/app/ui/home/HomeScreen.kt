// AgentWatch Android — v0.1 α scaffold — see RFC 001 §7.3
//
// HomeScreen.kt
// 主页：3 Tab + 顶部状态条。

package dev.agentwatch.app.ui.home

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.dp
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.width
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun HomeScreen(
    onOpenSession: (String) -> Unit,
    onOpenApproval: (String) -> Unit,
    onUnpair: () -> Unit = {}
) {
    var tab by rememberSaveable { mutableStateOf(HomeTab.Now) }

    Scaffold(
        topBar = { HomeStatusBar() },
        bottomBar = {
            NavigationBar {
                NavigationBarItem(
                    selected = tab == HomeTab.Now,
                    onClick = { tab = HomeTab.Now },
                    icon = { Text("◉") },
                    label = { Text("Now") }
                )
                NavigationBarItem(
                    selected = tab == HomeTab.History,
                    onClick = { tab = HomeTab.History },
                    icon = { Text("↺") },
                    label = { Text("History") }
                )
                NavigationBarItem(
                    selected = tab == HomeTab.Settings,
                    onClick = { tab = HomeTab.Settings },
                    icon = { Text("⚙") },
                    label = { Text("Settings") }
                )
            }
        }
    ) { inner ->
        Surface(
            modifier = Modifier
                .fillMaxSize()
                .padding(inner),
            color = MaterialTheme.colorScheme.background
        ) {
            when (tab) {
                HomeTab.Now -> NowTab(onOpenSession = onOpenSession, onOpenApproval = onOpenApproval)
                HomeTab.History -> HistoryTab()
                HomeTab.Settings -> SettingsTab(onUnpair = onUnpair)
            }
        }
    }
}

enum class HomeTab { Now, History, Settings }

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun HomeStatusBar() {
    Surface(color = MaterialTheme.colorScheme.surfaceContainerHighest) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 16.dp, vertical = 8.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            Spacer(
                modifier = Modifier
                    .size(8.dp)
                    .clip(CircleShape)
                    .background(Color(0xFF4CAF50))
            )
            Spacer(Modifier.width(8.dp))
            Text("Connected", style = MaterialTheme.typography.bodySmall)
            Spacer(Modifier.width(16.dp))
            Text("0 sessions", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
        HorizontalDivider()
    }
}
