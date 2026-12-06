import 'dart:convert';

import 'package:flutter/services.dart';

class CredentialManagerService {
  static const _channel = MethodChannel('com.gahariel.app/credential_manager');

  Future<Map<String, dynamic>> createPasskey(
    Map<String, dynamic> options,
  ) async {
    final jsonStr = await _channel.invokeMethod<String>('createPasskey', {
      'requestJson': jsonEncode(options),
    });
    if (jsonStr == null || jsonStr.isEmpty) {
      throw PlatformException(
        code: 'EMPTY_PASSKEY_RESPONSE',
        message: 'Android Credential Manager returned an empty registration response.',
      );
    }
    return jsonDecode(jsonStr) as Map<String, dynamic>;
  }

  Future<Map<String, dynamic>> getPasskey(Map<String, dynamic> options) async {
    final jsonStr = await _channel.invokeMethod<String>('getPasskey', {
      'requestJson': jsonEncode(options),
    });
    if (jsonStr == null || jsonStr.isEmpty) {
      throw PlatformException(
        code: 'EMPTY_PASSKEY_RESPONSE',
        message: 'Android Credential Manager returned an empty authentication response.',
      );
    }
    return jsonDecode(jsonStr) as Map<String, dynamic>;
  }
}
