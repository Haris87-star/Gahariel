import 'dart:convert';
import 'dart:typed_data';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:gahariel_mobile/core/auth/auth_helpers.dart';
import 'package:gahariel_mobile/core/i18n/app_strings.dart';
import 'package:gahariel_mobile/core/models/auth_models.dart';
import 'package:gahariel_mobile/core/network/api_client.dart';
import 'package:gahariel_mobile/core/providers/app_providers.dart';
import 'package:gahariel_mobile/core/theme/gahariel_theme.dart';
import 'package:gahariel_mobile/core/ui/site_camera_sheet.dart';
import 'package:gahariel_mobile/core/voice/global_mic_assistant.dart';
import 'package:gahariel_mobile/features/settings/utility_screens.dart';
import 'package:image_picker/image_picker.dart';
import 'package:material_ui/material_ui.dart';

// 1x1 valid PNG so Image.memory decodes cleanly in widget tests.
final Uint8List _kTinyTestImageBytes = base64Decode(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
);

class _Sprint82FakeApiClient extends ApiClient {
  _Sprint82FakeApiClient({this.onGet, this.onPost, this.onGetBytes})
    : super(secureStorage: const FlutterSecureStorage());

  final Future<Map<String, dynamic>> Function(String path)? onGet;
  final Future<Map<String, dynamic>> Function(
    String path,
    Map<String, dynamic>? body,
  )?
  onPost;
  final Future<List<int>> Function(String path)? onGetBytes;

  @override
  Future<Map<String, dynamic>> get(String path) =>
      onGet != null ? onGet!(path) : Future.value(<String, dynamic>{});

  @override
  Future<Map<String, dynamic>> post(
    String path, {
    Map<String, dynamic>? body,
    Map<String, String>? extraHeaders,
  }) =>
      onPost != null ? onPost!(path, body) : Future.value(<String, dynamic>{});

  @override
  Future<List<int>> getBytes(String path) => onGetBytes != null
      ? onGetBytes!(path)
      : Future<List<int>>.value(_kTinyTestImageBytes);
}

class _FixedAuthController extends AuthController {
  _FixedAuthController(super.ref, AuthSessionState initial) {
    state = initial;
  }

  @override
  Future<void> refreshSession() async {}
}

Widget _wrapWithRole({
  required Widget child,
  required String roleCode,
  ApiClient? api,
  AppLocale locale = AppLocale.en,
}) {
  final session = AuthSessionState(
    user: const AuthUser(
      id: 'usr_test_82',
      displayName: 'Test User',
      isPlatformAdmin: false,
    ),
    activeMembership: TenantMembership(
      tenantId: 'ten_test_82',
      tenantName: 'Gahariel Builders',
      roleCode: roleCode,
    ),
    csrfToken: 'csrf_test_82',
    isLoading: false,
  );

  return ProviderScope(
    key: ValueKey('scope_$roleCode'),
    overrides: [
      apiClientProvider.overrideWithValue(api ?? _Sprint82FakeApiClient()),
      localeProvider.overrideWith(
        (ref) => PersistedLocaleNotifier(
          ref.watch(secureStorageProvider),
          initial: locale,
        ),
      ),
      authControllerProvider.overrideWith(
        (ref) => _FixedAuthController(ref, session),
      ),
    ],
    child: MaterialApp(
      theme: buildGaharielTheme(brightness: Brightness.light),
      home: child,
    ),
  );
}

void main() {
  testWidgets(
    'SiteCameraSheet renders 2x2 categories, captures GPS tag, and submits WebP payload',
    (tester) async {
      String? postedPath;
      Map<String, dynamic>? postedBody;

      final api = _Sprint82FakeApiClient(
        onPost: (path, body) async {
          postedPath = path;
          postedBody = body;
          return {
            'id': 'med_01',
            'url': '/api/v1/media/med_01',
            'category': body?['category'],
          };
        },
      );

      final fakePlatform = SiteCameraPlatform(
        onPickImage: (_) async => XFile('/tmp/fake_slab.jpg'),
        onCompress: (_, _) async => CompressedSitePhoto(
          bytes: _kTinyTestImageBytes,
          mimeType: 'image/webp',
          originalBytes: 2400000,
          width: 1920,
          height: 1080,
        ),
        onFetchGps: () async => const GeoTagReading(
          latitude: 12.9716,
          longitude: 77.5946,
          accuracyM: 12,
        ),
      );

      await tester.pumpWidget(
        _wrapWithRole(
          roleCode: 'contractor_owner',
          api: api,
          child: Scaffold(
            body: SiteCameraSheet(
              projectId: 'prj_ind_1',
              projectName: 'Indiranagar Villa',
              platform: fakePlatform,
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();

      // Verify all 4 categories & GPS tag appear.
      expect(find.text('Daily Progress'), findsOneWidget);
      expect(find.text('Site Cover'), findsOneWidget);
      expect(find.text('Expense Bill'), findsOneWidget);
      expect(find.text('Delivery Challan'), findsOneWidget);
      expect(
        find.textContaining('GPS Tagged · 12.9716° N, 77.5946° E'),
        findsOneWidget,
      );

      // Select Site Cover category & capture photo.
      await tester.tap(find.text('Site Cover'));
      await tester.pumpAndSettle();

      await tester.tap(find.text('Take Photo'));
      await tester.pumpAndSettle();

      await tester.enterText(
        find.byType(TextField),
        'Front elevation stone cladding',
      );
      await tester.pumpAndSettle();

      await tester.ensureVisible(find.text('Upload Site Photo'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Upload Site Photo'));
      await tester.pumpAndSettle();

      expect(postedPath, '/api/v1/projects/prj_ind_1/media');
      expect(postedBody?['category'], 'site_cover');
      expect(postedBody?['mimeType'], 'image/webp');
      expect(postedBody?['caption'], 'Front elevation stone cladding');
      expect(postedBody?['latitude'], 12.9716);
      expect(postedBody?['longitude'], 77.5946);
      expect(postedBody?['geoAccuracyM'], 12.0);
      expect(postedBody?['capturedAt'], isNotEmpty);
      expect(
        base64Decode(postedBody!['dataBase64'] as String).length,
        lessThanOrEqualTo(500000),
      );
    },
  );

  testWidgets(
    'SitePhotoLightbox fetches authenticated image bytes, shows Geo-Verified badge, and opens Google Maps link',
    (tester) async {
      Uri? launchedUri;
      String? fetchedMediaPath;
      clearAuthenticatedMediaCache();
      final api = _Sprint82FakeApiClient(
        onGetBytes: (path) async {
          fetchedMediaPath = path;
          return _kTinyTestImageBytes;
        },
      );
      final fakePlatform = SiteCameraPlatform(
        onLaunchUrl: (uri) async {
          launchedUri = uri;
          return true;
        },
      );

      await tester.pumpWidget(
        _wrapWithRole(
          roleCode: 'customer',
          api: api,
          child: SitePhotoLightbox(
            platform: fakePlatform,
            media: const {
              'id': 'med_99',
              'url': '/api/v1/media/med_99',
              'category': 'daily_progress',
              'caption': 'First floor lintel cast',
              'uploadedByName': 'Suresh Supervisor',
              'latitude': 12.9716,
              'longitude': 77.5946,
              'geoAccuracyM': 10,
              'createdAt': '2027-01-02T09:30:00.000Z',
            },
          ),
        ),
      );
      await tester.pumpAndSettle();

      expect(fetchedMediaPath, '/api/v1/media/med_99');
      expect(find.text('First floor lintel cast'), findsOneWidget);
      expect(find.textContaining('Geo-Verified'), findsOneWidget);

      await tester.tap(find.text('Open in Google Maps'));
      await tester.pumpAndSettle();

      expect(launchedUri?.host, 'www.google.com');
      expect(launchedUri?.queryParameters['query'], '12.971600,77.594600');
    },
  );

  testWidgets(
    'Weekly settlement reminder toggle is visible only for contractor roles',
    (tester) async {
      final api = _Sprint82FakeApiClient(
        onGet: (_) async => {'passkeys': []},
      );

      expect(isSaturdayReminderEligibleRole('contractor_owner'), isTrue);
      expect(isSaturdayReminderEligibleRole('contractor_manager'), isTrue);
      expect(isSaturdayReminderEligibleRole('supervisor_engineer'), isFalse);
      expect(isSaturdayReminderEligibleRole('customer'), isFalse);
      expect(isSaturdayReminderEligibleRole('worker_subcontractor'), isFalse);
      expect(isSaturdayReminderEligibleRole('supplier'), isFalse);

      // Visible for contractor_owner
      await tester.pumpWidget(
        _wrapWithRole(
          roleCode: 'contractor_owner',
          api: api,
          child: const SecuritySettingsScreen(),
        ),
      );
      await tester.pumpAndSettle();
      expect(
        find.byKey(const Key('weekly_settlement_reminder_switch')),
        findsOneWidget,
      );

      // Hidden for customer & worker
      for (final nonContractorRole in [
        'customer',
        'worker_subcontractor',
        'supervisor_engineer',
        'supplier',
      ]) {
        await tester.pumpWidget(
          _wrapWithRole(
            roleCode: nonContractorRole,
            api: api,
            child: const SecuritySettingsScreen(),
          ),
        );
        await tester.pumpAndSettle();
        expect(
          find.byKey(const Key('weekly_settlement_reminder_switch')),
          findsNothing,
          reason: '$nonContractorRole should not see Saturday reminder',
        );
      }
    },
  );

  test(
    'Global Mic parser handles Kanglish material requests, attendance, camera, and expenses',
    () {
      const projects = [
        {'id': 'prj_ind', 'name': 'Indiranagar Villa', 'code': 'IND-01'},
        {'id': 'prj_whf', 'name': 'Whitefield Duplex', 'code': 'WHF-02'},
      ];
      const workers = [
        {'id': 'wrk_raju', 'displayName': 'Raju Mason'},
        {'id': 'wrk_anitha', 'displayName': 'Anitha Electrician'},
      ];

      final mreq = parseGlobalVoiceCommand(
        '50 bags cement Indiranagar site',
        projects: projects,
        workers: workers,
      );
      expect(mreq.kind, GlobalVoiceIntentKind.materialRequest);
      expect(mreq.projectId, 'prj_ind');
      expect(mreq.quantity, 50);
      expect(mreq.unit, 'bags');
      expect(mreq.materialName, 'Cement');

      final att = parseGlobalVoiceCommand(
        'Raju present today',
        projects: projects,
        workers: workers,
      );
      expect(att.kind, GlobalVoiceIntentKind.attendance);
      expect(att.workerId, 'wrk_raju');
      expect(att.attendanceStatus, 'present');

      final cam = parseGlobalVoiceCommand(
        'open camera Whitefield',
        projects: projects,
      );
      expect(cam.kind, GlobalVoiceIntentKind.openCamera);
      expect(cam.projectId, 'prj_whf');

      final exp = parseGlobalVoiceCommand('show expenses');
      expect(exp.kind, GlobalVoiceIntentKind.openExpenses);
    },
  );

  test('Trade formatter formats standard and custom construction trades', () {
    expect(
      formatWorkerTradeDisplay('bar_bender', null, AppLocale.en),
      'Bar Bender / Steel Fixer',
    );
    expect(
      formatWorkerTradeDisplay('bar_bender', null, AppLocale.kn),
      'ಬಾರ್ ಬೆಂಡರ್',
    );
    expect(
      formatWorkerTradeDisplay('other', 'Waterproofing', AppLocale.en),
      'Waterproofing',
    );
  });

  testWidgets(
    'GlobalVoiceAssistantSheet confirms Kanglish command into material request submission',
    (tester) async {
      String? postedPath;
      Map<String, dynamic>? postedBody;

      final api = _Sprint82FakeApiClient(
        onPost: (path, body) async {
          postedPath = path;
          postedBody = body;
          return {'id': 'mreq_voice_1', 'status': 'submitted'};
        },
      );

      await tester.pumpWidget(
        _wrapWithRole(
          roleCode: 'contractor_owner',
          api: api,
          child: Builder(
            builder: (context) => Scaffold(
              body: Center(
                child: ElevatedButton(
                  onPressed: () => showGlobalVoiceAssistantSheet(
                    context,
                    projects: const [
                      {'id': 'prj_ind', 'name': 'Indiranagar Villa'},
                    ],
                  ),
                  child: const Text('Open Mic'),
                ),
              ),
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();

      await tester.tap(find.text('Open Mic'));
      await tester.pumpAndSettle();

      await tester.tap(find.text('50 bags cement'));
      await tester.pumpAndSettle();

      expect(
        find.textContaining('Material Request: 50 bags Cement'),
        findsOneWidget,
      );

      await tester.tap(find.text('Confirm Action'));
      await tester.pumpAndSettle();

      expect(postedPath, '/api/v1/material-requests');
      expect(postedBody?['projectId'], 'prj_ind');
      expect(postedBody?['materialName'], 'Cement');
      expect(postedBody?['requestedQtyMilli'], 50000);
      expect(postedBody?['unit'], 'bags');
    },
  );
}
