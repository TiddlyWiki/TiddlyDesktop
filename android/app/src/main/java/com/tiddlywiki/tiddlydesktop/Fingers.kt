package com.tiddlywiki.tiddlydesktop

import com.tiddlywiki.tiddlydesktop.Speech.say
import android.annotation.TargetApi
import android.hardware.biometrics.BiometricPrompt
import android.os.Build
import android.os.CancellationSignal
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import android.util.Log
import org.json.JSONObject
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/**
 * Opens encrypted wikis with a fingerprint or the face, for those who want that. For each of these wikis Android keeps a key that it only lends out after it has recognised
 * the user, and that it throws away once another finger is added. What is in our own files is of no use without it. The page of the wiki does the asking, see unlock() in
 * page-tasks.js.
 */
@TargetApi(28)
object Fingers {
    private const val STORE = "AndroidKeyStore"
    private const val KIND = "AES/GCM/NoPadding"
    private const val START = 12 // so many bytes at the beginning are not secret, but different each time

    private fun nameOf(path: String) = "wiki $path"
    private fun make(name: String): SecretKey = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, STORE).run {
        init(KeyGenParameterSpec.Builder(name, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT).setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).setUserAuthenticationRequired(true).build())
        generateKey()
    }
    /** Has the user told Android their finger or face, and is that good enough for keys? Otherwise it makes none, which is the only answer that all versions of Android agree on. */
    private val possible get() = Build.VERSION.SDK_INT >= 28 && try { make("trial"); true } catch (e: Exception) { false }

    /** Without a label, nothing is offered. */
    fun offer(wiki: Wiki, then: (Map<String, Any?>) -> Unit) = Shell.inLine {
        val known = Brain.call("password", wiki.names) as JSONObject
        val kept = !known.isNull("sealed")
        if (!known.getBoolean("encrypted")) return@inLine then(emptyMap())
        if (!possible) { if (kept) forget(wiki.path); return@inLine then(emptyMap()) }
        then(mapOf("label" to say("Password/Finger"), "kept" to kept))
    }

    /** null: the user would rather type it. Empty: there is none, or none that could still be read. */
    fun give(page: Page, wiki: Wiki, then: (String?) -> Unit) = Shell.inLine {
        val sealed = (Brain.call("password", wiki.names) as JSONObject).let { if (it.isNull("sealed")) null else it.getString("sealed") }
        // Once for each time that the wiki is loaded
        if (sealed == null || page.unlocked) return@inLine then("")
        page.unlocked = true
        fun gone(e: Exception): String { Log.i("TiddlyDesktop", "password: $e"); forget(wiki.path); return "" }
        try {
            val bytes = Base64.decode(sealed, Base64.NO_WRAP)
            val cipher = Cipher.getInstance(KIND)
            cipher.init(Cipher.DECRYPT_MODE, KeyStore.getInstance(STORE).apply { load(null) }.getKey(nameOf(wiki.path), null), GCMParameterSpec(128, bytes, 0, START))
            recognise(page, say("Password/Open", wiki.title), say("Password/Type"), cipher) { yes ->
                then(if (yes == null) null else try { String(yes.doFinal(bytes, START, bytes.size - START)) } catch (e: Exception) { gone(e) })
            }
        } catch (e: Exception) { then(gone(e)) }
    }

    fun keep(page: Page, wiki: Wiki, text: String?) = Shell.inLine {
        // The one from before is of no use any more. At once: the new key has the same name.
        drop(wiki.path)
        if (text.isNullOrEmpty()) return@inLine
        fun failed(e: Exception) { Log.w("TiddlyDesktop", "password", e); Shell.main { Shell.tellUser(null, say("Password/NotKept")) } }
        try {
            val cipher = Cipher.getInstance(KIND)
            cipher.init(Cipher.ENCRYPT_MODE, make(nameOf(wiki.path)))
            recognise(page, say("Password/Finger"), say("Cancel"), cipher) { yes ->
                if (yes != null) try {
                    val sealed = Base64.encodeToString(yes.iv + yes.doFinal(text.toByteArray()), Base64.NO_WRAP)
                    Shell.inLine { Brain.call("password-keep", mapOf("path" to wiki.path, "sealed" to sealed)) }
                } catch (e: Exception) { failed(e) }
            }
        } catch (e: Exception) { failed(e) }
    }

    fun forget(path: String) = Shell.inLine { drop(path) }
    private fun drop(path: String) {
        Brain.call("password-keep", mapOf("path" to path, "sealed" to ""))
        if (Build.VERSION.SDK_INT >= 28) KeyStore.getInstance(STORE).apply { load(null) }.deleteEntry(nameOf(path))
    }

    /** Lets Android recognise the user, who can also choose `other`. After that the cipher works. */
    private fun recognise(page: Page, title: String, other: String, cipher: Cipher, then: (Cipher?) -> Unit) = Shell.main {
        var said = false
        fun answer(yes: Cipher?) { if (!said) { said = true; then(yes) } }
        val screen = page.place
        if (screen == null || screen.isFinishing) return@main answer(null)
        try {
            val prompt = BiometricPrompt.Builder(screen).setTitle(title).setNegativeButton(other, screen.mainExecutor) { _, _ -> answer(null) }
            // A look is enough, without another tap
            if (Build.VERSION.SDK_INT >= 29) prompt.setConfirmationRequired(false)
            prompt.build().authenticate(BiometricPrompt.CryptoObject(cipher), CancellationSignal(), screen.mainExecutor, object : BiometricPrompt.AuthenticationCallback() {
                override fun onAuthenticationSucceeded(result: BiometricPrompt.AuthenticationResult) = answer(result.cryptoObject.cipher)
                // The user has left, or Android has not recognised them too often
                override fun onAuthenticationError(code: Int, text: CharSequence?) = answer(null)
            })
        } catch (e: Exception) { Log.w("TiddlyDesktop", "fingerprint", e); answer(null) }
    }
}
