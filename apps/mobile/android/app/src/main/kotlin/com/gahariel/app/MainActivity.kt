package com.gahariel.app

import androidx.credentials.CreatePublicKeyCredentialRequest
import androidx.credentials.CredentialManager
import androidx.credentials.GetCredentialRequest
import androidx.credentials.GetPublicKeyCredentialOption
import androidx.credentials.PublicKeyCredential
import androidx.credentials.exceptions.CreateCredentialCancellationException
import androidx.credentials.exceptions.CreateCredentialException
import androidx.credentials.exceptions.CreateCredentialInterruptedException
import androidx.credentials.exceptions.CreateCredentialProviderConfigurationException
import androidx.credentials.exceptions.GetCredentialCancellationException
import androidx.credentials.exceptions.GetCredentialException
import androidx.credentials.exceptions.GetCredentialInterruptedException
import androidx.credentials.exceptions.GetCredentialProviderConfigurationException
import androidx.credentials.exceptions.NoCredentialException
import androidx.credentials.exceptions.publickeycredential.CreatePublicKeyCredentialDomException
import androidx.credentials.exceptions.publickeycredential.GetPublicKeyCredentialDomException
import io.flutter.embedding.android.FlutterActivity
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.plugin.common.MethodChannel
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch

class MainActivity : FlutterActivity() {
    private val channelName = "com.gahariel.app/credential_manager"
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main)

    override fun configureFlutterEngine(flutterEngine: FlutterEngine) {
        super.configureFlutterEngine(flutterEngine)
        val credentialManager = CredentialManager.create(this)

        MethodChannel(flutterEngine.dartExecutor.binaryMessenger, channelName)
            .setMethodCallHandler { call, result ->
                when (call.method) {
                    "createPasskey" -> {
                        val requestJson = call.argument<String>("requestJson")
                        if (requestJson.isNullOrBlank()) {
                            result.error("INVALID_ARGS", "requestJson is required", null)
                            return@setMethodCallHandler
                        }
                        scope.launch {
                            try {
                                val req = CreatePublicKeyCredentialRequest(requestJson = requestJson)
                                val resp = credentialManager.createCredential(
                                    context = this@MainActivity,
                                    request = req,
                                )
                                val regJson = resp.data.getString(
                                    "androidx.credentials.BUNDLE_KEY_REGISTRATION_RESPONSE_JSON",
                                )
                                result.success(regJson)
                            } catch (e: CreateCredentialException) {
                                val code = when (e) {
                                    is CreateCredentialCancellationException -> "PASSKEY_CREATE_CANCELLED"
                                    is CreateCredentialInterruptedException -> "PASSKEY_CREATE_INTERRUPTED"
                                    is CreateCredentialProviderConfigurationException -> "PASSKEY_PROVIDER_UNAVAILABLE"
                                    is CreatePublicKeyCredentialDomException -> "PASSKEY_DOMAIN_ERROR"
                                    else -> "PASSKEY_CREATE_FAILED"
                                }
                                result.error(code, e.errorMessage?.toString() ?: e.message, e.type)
                            } catch (e: Exception) {
                                result.error("PASSKEY_CREATE_ERROR", e.message, null)
                            }
                        }
                    }

                    "getPasskey" -> {
                        val requestJson = call.argument<String>("requestJson")
                        if (requestJson.isNullOrBlank()) {
                            result.error("INVALID_ARGS", "requestJson is required", null)
                            return@setMethodCallHandler
                        }
                        scope.launch {
                            try {
                                val option = GetPublicKeyCredentialOption(requestJson = requestJson)
                                val req = GetCredentialRequest(listOf(option))
                                val resp = credentialManager.getCredential(
                                    context = this@MainActivity,
                                    request = req,
                                )
                                val cred = resp.credential
                                if (cred is PublicKeyCredential) {
                                    result.success(cred.authenticationResponseJson)
                                } else {
                                    result.error("UNEXPECTED_CREDENTIAL", "Expected PublicKeyCredential", null)
                                }
                            } catch (e: GetCredentialException) {
                                val code = when (e) {
                                    is GetCredentialCancellationException -> "PASSKEY_CANCELLED"
                                    is NoCredentialException -> "PASSKEY_NOT_FOUND"
                                    is GetCredentialInterruptedException -> "PASSKEY_INTERRUPTED"
                                    is GetCredentialProviderConfigurationException -> "PASSKEY_PROVIDER_UNAVAILABLE"
                                    is GetPublicKeyCredentialDomException -> "PASSKEY_DOMAIN_ERROR"
                                    else -> "PASSKEY_GET_FAILED"
                                }
                                result.error(code, e.errorMessage?.toString() ?: e.message, e.type)
                            } catch (e: Exception) {
                                result.error("PASSKEY_GET_ERROR", e.message, null)
                            }
                        }
                    }

                    else -> result.notImplemented()
                }
            }
    }

    override fun onDestroy() {
        scope.cancel()
        super.onDestroy()
    }
}
