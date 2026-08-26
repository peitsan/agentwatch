// AgentWatch Android — v0.1 α scaffold — see RFC 001 §7.3
//
// ApprovalScreen.kt
// 审批视图：命令预览 + 风险等级 + Allow/Deny/Always Allow。

package dev.agentwatch.app.ui.approval

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.ArrowBack
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import dev.agentwatch.app.shared.RiskTier

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ApprovalScreen(
    decisionId: String,
    onBack: () -> Unit,
    viewModel: ApprovalViewModel = viewModel()
) {
    val state by viewModel.state.collectAsStateWithLifecycle()

    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text("Approval") },
                navigationIcon = {
                    IconButton(onClick = onBack) {
                        Icon(Icons.Filled.ArrowBack, contentDescription = "Back")
                    }
                }
            )
        }
    ) { inner ->
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(inner)
                .padding(16.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            Text("Decision", style = MaterialTheme.typography.titleMedium)
            Text(decisionId, style = MaterialTheme.typography.bodySmall)
            Text("Agent: ${state.agentName}", style = MaterialTheme.typography.bodySmall)
            RiskBadge(tier = state.risk)

            Text("Command Preview", style = MaterialTheme.typography.titleMedium)
            Surface(
                shape = RoundedCornerShape(8.dp),
                color = MaterialTheme.colorScheme.surfaceContainerHigh,
                modifier = Modifier.fillMaxWidth()
            ) {
                Text(
                    state.command,
                    modifier = Modifier.padding(12.dp),
                    style = MaterialTheme.typography.bodySmall
                )
            }

            Text("Impact", style = MaterialTheme.typography.titleMedium)
            Text(state.impact, style = MaterialTheme.typography.bodySmall)

            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Button(
                    onClick = { viewModel.respond(ApprovalResponse.Allow) },
                    modifier = Modifier.fillMaxWidth(),
                    colors = ButtonDefaults.buttonColors(containerColor = Color(0xFF4CAF50))
                ) { Text("Allow") }
                OutlinedButton(
                    onClick = { viewModel.respond(ApprovalResponse.AlwaysAllow) },
                    modifier = Modifier.fillMaxWidth()
                ) { Text("Always Allow") }
                OutlinedButton(
                    onClick = { viewModel.respond(ApprovalResponse.Deny) },
                    modifier = Modifier.fillMaxWidth()
                ) { Text("Deny") }
            }
        }
    }
}

@Composable
fun RiskBadge(tier: RiskTier) {
    val color = when (tier) {
        RiskTier.Low -> Color(0xFF4CAF50)
        RiskTier.Medium -> Color(0xFFFFC107)
        RiskTier.High -> Color(0xFFFF9800)
        RiskTier.Critical -> Color(0xFFE53935)
    }
    Surface(
        shape = RoundedCornerShape(16.dp),
        color = color.copy(alpha = 0.15f),
        modifier = Modifier
            .clip(RoundedCornerShape(16.dp))
            .background(color.copy(alpha = 0.15f))
    ) {
        Text(
            "Risk: ${tier.displayName}",
            modifier = Modifier.padding(horizontal = 12.dp, vertical = 4.dp),
            color = color,
            style = MaterialTheme.typography.labelLarge
        )
    }
}
