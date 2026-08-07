import org.jetbrains.kotlin.gradle.dsl.JvmTarget

plugins {
    kotlin("jvm") version "2.1.0"
    kotlin("plugin.serialization") version "2.1.0"
    id("org.jlleitschuh.gradle.ktlint") version "12.1.1"
    id("org.jetbrains.dokka") version "1.9.20"
}

group = "com.starfish"
version = "0.1.0"

repositories {
    mavenCentral()
}

// Target JVM 17 bytecode (so consumers on 17+ work) while building with whatever
// JDK is running the build (21 locally, 17 in CI). Avoids a toolchain download.
kotlin {
    compilerOptions {
        jvmTarget.set(JvmTarget.JVM_17)
    }
}

java {
    sourceCompatibility = JavaVersion.VERSION_17
    targetCompatibility = JavaVersion.VERSION_17
}

dependencies {
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-core:1.9.0")
    implementation("org.jetbrains.kotlinx:kotlinx-serialization-json:1.7.3")
    implementation("com.squareup.okhttp3:okhttp:4.12.0")

    testImplementation(kotlin("test"))
    testImplementation("org.junit.jupiter:junit-jupiter:5.11.3")
    testImplementation("org.jetbrains.kotlinx:kotlinx-coroutines-test:1.9.0")
    testRuntimeOnly("org.junit.platform:junit-platform-launcher")
}

// Dedicated source set for integration tests that run against a live server.
// They read STARFISH_SERVER_URL and skip when it is unset, so they never run as
// part of the normal unit-test task.
sourceSets {
    create("integrationTest") {
        compileClasspath += sourceSets.main.get().output + sourceSets.test.get().output
        runtimeClasspath += sourceSets.main.get().output + sourceSets.test.get().output
    }
}

val integrationTestImplementation: Configuration by configurations.getting {
    extendsFrom(configurations.testImplementation.get())
}
configurations["integrationTestRuntimeOnly"].extendsFrom(configurations.testRuntimeOnly.get())

val integrationTest by tasks.registering(Test::class) {
    description = "Runs integration tests against a live Starfish server."
    group = "verification"
    testClassesDirs = sourceSets["integrationTest"].output.classesDirs
    classpath = sourceSets["integrationTest"].runtimeClasspath
    useJUnitPlatform()
    // Pass the server URL through to the tests; they skip when it is absent.
    System.getenv("STARFISH_SERVER_URL")?.let { environment("STARFISH_SERVER_URL", it) }
    shouldRunAfter(tasks.test)
    // Always re-run: results depend on a live server, not just on the sources.
    outputs.upToDateWhen { false }
}

tasks.test {
    useJUnitPlatform()
}

ktlint {
    version.set("1.4.1")
    filter {
        exclude { it.file.path.contains("/build/") }
    }
}

// Render the public Kotlin API reference as a self-contained static HTML site
// under build/api-docs so the docs-site aggregation can copy it verbatim.
tasks.dokkaHtml {
    outputDirectory.set(layout.buildDirectory.dir("api-docs"))
}
