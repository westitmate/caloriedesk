package au.com.westitmate.caloriedesk

import android.os.Bundle
import androidx.core.splashscreen.SplashScreen.Companion.installSplashScreen
import androidx.health.connect.client.PermissionController
import com.getcapacitor.BridgeActivity

class MainActivity : BridgeActivity() {
    private var onHealthPermissionsResult: (() -> Unit)? = null
    private val healthPermissionLauncher = registerForActivityResult(
        PermissionController.createRequestPermissionResultContract()
    ) {
        val callback = onHealthPermissionsResult
        onHealthPermissionsResult = null
        callback?.invoke()
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        installSplashScreen()
        registerPlugin(CalorieDeskNativePlugin::class.java)
        super.onCreate(savedInstanceState)
    }

    fun requestHealthPermissions(permissions: Set<String>, completed: () -> Unit) {
        check(onHealthPermissionsResult == null)
        onHealthPermissionsResult = completed
        try {
            healthPermissionLauncher.launch(permissions)
        } catch (error: Exception) {
            onHealthPermissionsResult = null
            throw error
        }
    }
}
