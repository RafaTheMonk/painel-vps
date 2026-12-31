import groovy.json.JsonSlurper
import javax.inject.Inject

plugins {
    id("com.android.application")
}

// A versão é a do package.json, a mesma do computador. 1.2.3 vira o código 10203.
val versao = (JsonSlurper().parseText(
    providers.fileContents(rootProject.layout.projectDirectory.file("../package.json")).asText.get()
) as Map<*, *>)["version"] as String

android {
    namespace = "com.britossoftware.painelvps"
    compileSdk = 36
    enableKotlin = false // só tem Java

    defaultConfig {
        applicationId = "com.britossoftware.painelvps"
        minSdk = 29
        targetSdk = 36
        versionName = versao
        versionCode = versao.split(".").fold(0) { total, n -> total * 100 + n.toInt() }
    }

    buildTypes {
        debug {
            // Convive com a versão de verdade no mesmo celular, sem mexer no token dela.
            applicationIdSuffix = ".teste"
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}

// Junta a página do computador e a ponte do celular (movel/montar.mjs) nos arquivos do aplicativo.
abstract class MontarPagina @Inject constructor(private val processos: ExecOperations) : DefaultTask() {
    @get:InputFiles
    @get:PathSensitive(PathSensitivity.RELATIVE)
    abstract val fontes: ConfigurableFileCollection

    @get:Internal
    abstract val script: RegularFileProperty

    @get:OutputDirectory
    abstract val saida: DirectoryProperty

    @TaskAction
    fun montar() {
        processos.exec { commandLine("node", script.get().asFile.path, saida.get().asFile.path) }
    }
}

val raiz = rootProject.layout.projectDirectory.dir("..")
val montarPagina = tasks.register<MontarPagina>("montarPagina") {
    fontes.from(raiz.dir("web"), raiz.dir("src"), raiz.dir("movel"), raiz.dir("icone"), raiz.file("package.json"))
    script = raiz.file("movel/montar.mjs")
}
androidComponents {
    onVariants { it.sources.assets?.addGeneratedSourceDirectory(montarPagina, MontarPagina::saida) }
}
