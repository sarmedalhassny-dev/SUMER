package com.sumer.app

import android.annotation.SuppressLint
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.os.Bundle
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import android.webkit.WebResourceResponse
import androidx.appcompat.app.AppCompatActivity

class MainActivity : AppCompatActivity() {
  private lateinit var webView: WebView
  private var loadingRemote = false

  private lateinit var remoteUrl: String
  private val localUrl = "file:///android_asset/index.html"

  @SuppressLint("SetJavaScriptEnabled")
  override fun onCreate(savedInstanceState: Bundle?) {
    setTheme(R.style.Theme_Sumer)
    super.onCreate(savedInstanceState)
    setContentView(R.layout.activity_main)

    remoteUrl = getString(R.string.remote_url)
    webView = findViewById(R.id.webView)
    val settings = webView.settings
    settings.javaScriptEnabled = true
    settings.domStorageEnabled = true
    settings.allowFileAccess = true
    settings.allowContentAccess = true

    webView.webViewClient = object : WebViewClient() {
      override fun shouldOverrideUrlLoading(
        view: WebView,
        request: WebResourceRequest
      ): Boolean {
        return false
      }

      override fun onReceivedError(
        view: WebView,
        request: WebResourceRequest,
        error: WebResourceError
      ) {
        if (loadingRemote && request.isForMainFrame) {
          loadingRemote = false
          view.loadUrl(localUrl)
        }
      }

      override fun onReceivedHttpError(
        view: WebView,
        request: WebResourceRequest,
        errorResponse: WebResourceResponse
      ) {
        if (loadingRemote && request.isForMainFrame) {
          loadingRemote = false
          view.loadUrl(localUrl)
        }
      }
    }

    loadStartPage()
  }

  private fun loadStartPage() {
    val trimmedRemote = remoteUrl.trim()
    if (trimmedRemote.isNotEmpty() && isOnline()) {
      loadingRemote = true
      webView.loadUrl(trimmedRemote)
    } else {
      loadingRemote = false
      webView.loadUrl(localUrl)
    }
  }

  private fun isOnline(): Boolean {
    val cm = getSystemService(CONNECTIVITY_SERVICE) as ConnectivityManager
    val network = cm.activeNetwork ?: return false
    val caps = cm.getNetworkCapabilities(network) ?: return false
    return caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
  }

  override fun onBackPressed() {
    if (::webView.isInitialized && webView.canGoBack()) {
      webView.goBack()
    } else {
      super.onBackPressed()
    }
  }
}
