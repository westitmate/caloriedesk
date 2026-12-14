package au.com.westitmate.caloriedesk

import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.Intent
import android.speech.RecognizerIntent
import androidx.activity.result.ActivityResult
import androidx.health.connect.client.HealthConnectClient
import androidx.health.connect.client.aggregate.AggregateMetric
import androidx.health.connect.client.permission.HealthPermission
import androidx.health.connect.client.records.ActiveCaloriesBurnedRecord
import androidx.health.connect.client.records.StepsRecord
import androidx.health.connect.client.request.AggregateRequest
import androidx.health.connect.client.time.TimeRangeFilter
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.ActivityCallback
import com.getcapacitor.annotation.CapacitorPlugin
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import org.json.JSONObject
import java.time.LocalDate
import java.time.ZoneId

@CapacitorPlugin(name = "CalorieDeskNative")
class CalorieDeskNativePlugin : Plugin() {
    private val tasks = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    private val stepsPermission = HealthPermission.getReadPermission(StepsRecord::class)
    private val caloriesPermission = HealthPermission.getReadPermission(ActiveCaloriesBurnedRecord::class)
    private val healthPermissions = setOf(stepsPermission, caloriesPermission)

    @PluginMethod
    fun connectHealth(call: PluginCall) {
        if (HealthConnectClient.getSdkStatus(context) != HealthConnectClient.SDK_AVAILABLE) {
            call.reject("Set up or update Health Connect on this phone first.")
            return
        }
        activity.runOnUiThread {
            try {
                (activity as MainActivity).requestHealthPermissions(healthPermissions) { call.resolve() }
            } catch (_: Exception) {
                call.reject("Could not open Health Connect permissions.")
            }
        }
    }

    @PluginMethod
    fun readActivity(call: PluginCall) {
        tasks.launch {
            try {
                if (HealthConnectClient.getSdkStatus(context) != HealthConnectClient.SDK_AVAILABLE) {
                    call.resolve(JSObject().put("available", false))
                    return@launch
                }
                val client = HealthConnectClient.getOrCreate(context)
                val permissions = client.permissionController.getGrantedPermissions()
                val canReadSteps = stepsPermission in permissions
                val canReadCalories = caloriesPermission in permissions
                val response = JSObject()
                    .put("available", true)
                    .put("connected", canReadSteps || canReadCalories)
                    .put("steps", JSONObject.NULL)
                    .put("activeCalories", JSONObject.NULL)
                if (canReadSteps || canReadCalories) {
                    val day = LocalDate.parse(requireNotNull(call.getString("date")))
                    val zone = ZoneId.systemDefault()
                    val range = TimeRangeFilter.between(
                        day.atStartOfDay(zone).toInstant(), day.plusDays(1).atStartOfDay(zone).toInstant()
                    )
                    val metrics = buildSet<AggregateMetric<*>> {
                        if (canReadSteps) add(StepsRecord.COUNT_TOTAL)
                        if (canReadCalories) add(ActiveCaloriesBurnedRecord.ACTIVE_CALORIES_TOTAL)
                    }
                    val totals = client.aggregate(AggregateRequest(metrics = metrics, timeRangeFilter = range))
                    totals[StepsRecord.COUNT_TOTAL]?.let { response.put("steps", it) }
                    totals[ActiveCaloriesBurnedRecord.ACTIVE_CALORIES_TOTAL]?.let {
                        response.put("activeCalories", it.inKilocalories)
                    }
                }
                call.resolve(response)
            } catch (error: CancellationException) {
                throw error
            } catch (_: Exception) {
                call.reject("Could not read Health Connect for this date. Check your permissions and date.")
            }
        }
    }

    @PluginMethod
    fun dictateFood(call: PluginCall) {
        val intent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
            putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
            putExtra(RecognizerIntent.EXTRA_LANGUAGE, "en-AU")
            putExtra(RecognizerIntent.EXTRA_PROMPT, "Say a food name or a weight and food")
            putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1)
        }
        activity.runOnUiThread {
            try {
                startActivityForResult(call, intent, "onFoodDictated")
            } catch (_: ActivityNotFoundException) {
                call.reject("Speech recognition is unavailable on this phone.")
            } catch (_: SecurityException) {
                call.reject("Speech recognition is unavailable on this phone.")
            }
        }
    }

    @ActivityCallback
    private fun onFoodDictated(call: PluginCall?, result: ActivityResult) {
        val text = if (result.resultCode == Activity.RESULT_OK) {
            result.data?.getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS)?.firstOrNull().orEmpty()
        } else {
            ""
        }
        call?.resolve(JSObject().put("text", text))
    }

    @PluginMethod
    fun exportFile(call: PluginCall) {
        val name = call.getString("name")
        val mimeType = call.getString("mimeType")
        if (name.isNullOrBlank() || mimeType !in listOf("application/json", "text/csv") || call.getString("text") == null) {
            call.reject("The export file could not be prepared.")
            return
        }
        val intent = Intent(Intent.ACTION_CREATE_DOCUMENT).apply {
            addCategory(Intent.CATEGORY_OPENABLE)
            type = mimeType
            putExtra(Intent.EXTRA_TITLE, name)
        }
        startActivityForResult(call, intent, "writeExport")
    }

    @ActivityCallback
    private fun writeExport(call: PluginCall?, result: ActivityResult) {
        if (call == null) return
        val target = result.data?.data
        if (result.resultCode != Activity.RESULT_OK || target == null) {
            call.resolve(JSObject().put("saved", false))
            return
        }
        try {
            requireNotNull(context.contentResolver.openOutputStream(target)).bufferedWriter().use {
                it.write(requireNotNull(call.getString("text")))
            }
            call.resolve(JSObject().put("saved", true))
        } catch (_: Exception) {
            call.reject("Could not save the export file.")
        }
    }

    override fun handleOnDestroy() {
        tasks.cancel()
        super.handleOnDestroy()
    }
}
