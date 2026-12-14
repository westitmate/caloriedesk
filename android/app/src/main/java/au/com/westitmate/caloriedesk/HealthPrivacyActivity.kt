package au.com.westitmate.caloriedesk

import android.app.Activity
import android.app.AlertDialog
import android.os.Bundle

class HealthPrivacyActivity : Activity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        AlertDialog.Builder(this)
            .setTitle("CalorieDesk health data")
            .setMessage("With your permission, CalorieDesk reads your daily steps and active calories from Health Connect. These totals are displayed on this device and are not uploaded to CalorieDesk or included in diary exports. You can revoke access in Health Connect at any time.")
            .setPositiveButton("Close") { _, _ -> finish() }
            .setOnDismissListener { finish() }
            .show()
    }
}
