// AgentWatch Android — v0.1 α scaffold — see RFC 001 §7.3
//
// MainActivity.kt
// Compose 入口。v0.1 α：单 NavHost 三个 destination（pairing / home / session / approval）。

package dev.agentwatch.app

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.material3.Surface
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.navigation.NavHostController
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.rememberNavController
import dev.agentwatch.app.ui.approval.ApprovalScreen
import dev.agentwatch.app.ui.home.HomeScreen
import dev.agentwatch.app.ui.pairing.PairingScreen
import dev.agentwatch.app.ui.session.SessionScreen
import dev.agentwatch.app.ui.theme.AgentWatchTheme

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        setContent {
            AgentWatchTheme {
                Surface(modifier = Modifier.fillMaxSize()) {
                    AppNav()
                }
            }
        }
    }
}

private object Routes {
    const val Pairing = "pairing"
    const val Home = "home"
    const val Session = "session/{sessionId}"
    const val Approval = "approval/{decisionId}"

    fun session(id: String) = "session/$id"
    fun approval(id: String) = "approval/$id"
}

@Composable
private fun AppNav() {
    val nav: NavHostController = rememberNavController()
    NavHost(navController = nav, startDestination = Routes.Pairing) {
        composable(Routes.Pairing) {
            PairingScreen(onPaired = {
                nav.navigate(Routes.Home) {
                    popUpTo(Routes.Pairing) { inclusive = true }
                }
            })
        }
        composable(Routes.Home) {
            HomeScreen(
                onOpenSession = { id -> nav.navigate(Routes.session(id)) },
                onOpenApproval = { id -> nav.navigate(Routes.approval(id)) }
            )
        }
        composable(Routes.Session) { backStack ->
            val id = backStack.arguments?.getString("sessionId").orEmpty()
            SessionScreen(sessionId = id, onBack = { nav.popBackStack() })
        }
        composable(Routes.Approval) { backStack ->
            val id = backStack.arguments?.getString("decisionId").orEmpty()
            ApprovalScreen(decisionId = id, onBack = { nav.popBackStack() })
        }
    }
}
