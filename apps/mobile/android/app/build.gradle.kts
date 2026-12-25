import java.io.File

plugins {
    id("com.android.application")
    id("dev.flutter.flutter-gradle-plugin")
}

val ksPath: String = System.getenv("GAHARIEL_KEYSTORE_PATH")
    ?: "${System.getProperty("user.home")}/.gahariel-android/gahariel-release.jks"
val ksPassFile = File("${System.getProperty("user.home")}/.gahariel-android/keystore-pass.txt")
val ksPass: String = System.getenv("GAHARIEL_KEYSTORE_PASS")
    ?: if (ksPassFile.exists()) ksPassFile.readText().trim() else ""

android {
    namespace = "com.gahariel.app"
    compileSdk = 36
    ndkVersion = flutter.ndkVersion

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    defaultConfig {
        applicationId = "com.gahariel.app"
        minSdk = 24
        targetSdk = 35
        versionCode = 1210
        versionName = "0.12.10-mobile-beta"
    }

    signingConfigs {
        create("release") {
            if (File(ksPath).exists() && ksPass.isNotEmpty()) {
                storeFile = file(ksPath)
                storePassword = ksPass
                keyAlias = "gahariel"
                keyPassword = ksPass
            }
        }
    }

    buildTypes {
        debug {
            applicationIdSuffix = ".qa"
        }
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro",
            )
            if (File(ksPath).exists() && ksPass.isNotEmpty()) {
                signingConfig = signingConfigs.getByName("release")
            }
        }
    }
}

kotlin {
    compilerOptions {
        jvmTarget = org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17
    }
}

dependencies {
    implementation("androidx.credentials:credentials:1.3.0")
    implementation("androidx.credentials:credentials-play-services-auth:1.3.0")
}

flutter {
    source = "../.."
}
