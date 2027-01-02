import 'dart:convert';
import 'dart:typed_data';
import 'dart:ui' as ui;

import 'package:flutter_image_compress/flutter_image_compress.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:geolocator/geolocator.dart';
import 'package:image_picker/image_picker.dart';
import 'package:material_ui/material_ui.dart';
import 'package:permission_handler/permission_handler.dart';
import 'package:speech_to_text/speech_to_text.dart';
import 'package:url_launcher/url_launcher.dart';

import '../i18n/app_strings.dart';
import '../network/api_client.dart';
import '../providers/app_providers.dart';
import '../theme/gahariel_theme.dart';

enum SiteMediaCategory {
  dailyProgress(
    apiValue: 'daily_progress',
    labelEn: 'Daily Progress',
    labelKn: 'ದೈನಂದಿನ ಪ್ರಗತಿ',
    icon: Icons.construction_rounded,
  ),
  siteCover(
    apiValue: 'site_cover',
    labelEn: 'Site Cover',
    labelKn: 'ಸೈಟ್ ಮುಖಪುಟ',
    icon: Icons.home_work_rounded,
  ),
  expenseBill(
    apiValue: 'expense_bill',
    labelEn: 'Expense Bill',
    labelKn: 'ಖರ್ಚು ಬಿಲ್',
    icon: Icons.receipt_long_rounded,
  ),
  deliveryChallan(
    apiValue: 'delivery_challan',
    labelEn: 'Delivery Challan',
    labelKn: 'ಡೆಲಿವರಿ ಚಲನ್',
    icon: Icons.local_shipping_rounded,
  );

  const SiteMediaCategory({
    required this.apiValue,
    required this.labelEn,
    required this.labelKn,
    required this.icon,
  });

  final String apiValue;
  final String labelEn;
  final String labelKn;
  final IconData icon;

  String label(AppLocale locale) => locale == AppLocale.kn ? labelKn : labelEn;

  static SiteMediaCategory fromApi(String? raw) {
    for (final item in SiteMediaCategory.values) {
      if (item.apiValue == raw) return item;
    }
    return SiteMediaCategory.dailyProgress;
  }
}

class GeoTagReading {
  const GeoTagReading({
    required this.latitude,
    required this.longitude,
    this.accuracyM,
  });

  final double latitude;
  final double longitude;
  final double? accuracyM;

  String formattedCoords() {
    final latDir = latitude >= 0 ? 'N' : 'S';
    final lngDir = longitude >= 0 ? 'E' : 'W';
    final accText = accuracyM != null ? ' (±${accuracyM!.round()}m)' : '';
    return '${latitude.abs().toStringAsFixed(4)}° $latDir, '
        '${longitude.abs().toStringAsFixed(4)}° $lngDir$accText';
  }

  Uri googleMapsUri() => Uri.parse(
    'https://www.google.com/maps/search/?api=1&query=${latitude.toStringAsFixed(6)},${longitude.toStringAsFixed(6)}',
  );
}

class CompressedSitePhoto {
  const CompressedSitePhoto({
    required this.bytes,
    required this.mimeType,
    required this.originalBytes,
    this.width,
    this.height,
  });

  final Uint8List bytes;
  final String mimeType;
  final int originalBytes;
  final int? width;
  final int? height;
}

class SiteCameraPlatform {
  const SiteCameraPlatform({
    this.onPickImage,
    this.onCompress,
    this.onFetchGps,
    this.onLaunchUrl,
  });

  final Future<XFile?> Function(ImageSource source)? onPickImage;
  final Future<CompressedSitePhoto> Function(
    String filePath,
    SiteMediaCategory category,
  )?
  onCompress;
  final Future<GeoTagReading?> Function()? onFetchGps;
  final Future<bool> Function(Uri uri)? onLaunchUrl;

  Future<XFile?> pickImage(ImageSource source) async {
    if (onPickImage != null) {
      return onPickImage!(source);
    }
    if (source == ImageSource.camera) {
      var perm = await Permission.camera.status;
      if (!perm.isGranted) {
        perm = await Permission.camera.request();
      }
      if (!perm.isGranted) {
        throw StateError('CAMERA_PERMISSION_DENIED');
      }
    }
    return ImagePicker().pickImage(
      source: source,
      imageQuality: 98,
      maxWidth: 2560,
      maxHeight: 2560,
    );
  }

  Future<CompressedSitePhoto> compressPhoto(
    String filePath,
    SiteMediaCategory category,
  ) async {
    if (onCompress != null) {
      return onCompress!(filePath, category);
    }
    return defaultCompressSitePhoto(filePath, category);
  }

  Future<GeoTagReading?> fetchGps() async {
    if (onFetchGps != null) {
      return onFetchGps!();
    }
    final serviceEnabled = await Geolocator.isLocationServiceEnabled();
    if (!serviceEnabled) return null;

    var perm = await Geolocator.checkPermission();
    if (perm == LocationPermission.denied) {
      perm = await Geolocator.requestPermission();
    }
    if (perm == LocationPermission.denied ||
        perm == LocationPermission.deniedForever) {
      return null;
    }

    try {
      final pos = await Geolocator.getCurrentPosition(
        locationSettings: const LocationSettings(
          accuracy: LocationAccuracy.high,
          timeLimit: Duration(seconds: 8),
        ),
      );
      return GeoTagReading(
        latitude: pos.latitude,
        longitude: pos.longitude,
        accuracyM: pos.accuracy,
      );
    } catch (_) {
      try {
        final pos = await Geolocator.getCurrentPosition(
          locationSettings: const LocationSettings(
            accuracy: LocationAccuracy.medium,
            timeLimit: Duration(seconds: 6),
          ),
        );
        return GeoTagReading(
          latitude: pos.latitude,
          longitude: pos.longitude,
          accuracyM: pos.accuracy,
        );
      } catch (_) {
        final last = await Geolocator.getLastKnownPosition();
        if (last == null) return null;
        return GeoTagReading(
          latitude: last.latitude,
          longitude: last.longitude,
          accuracyM: last.accuracy,
        );
      }
    }
  }

  Future<bool> openUrl(Uri uri) async {
    if (onLaunchUrl != null) {
      return onLaunchUrl!(uri);
    }
    return launchUrl(uri, mode: LaunchMode.externalApplication);
  }

  static Future<CompressedSitePhoto> defaultCompressSitePhoto(
    String filePath,
    SiteMediaCategory category,
  ) async {
    final isDocument =
        category == SiteMediaCategory.deliveryChallan ||
        category == SiteMediaCategory.expenseBill;
    final targetDim = isDocument ? 2048 : 1920;
    final qualities = isDocument ? const [86, 78, 72] : const [84, 78, 72];
    final xFile = XFile(filePath);
    final originalBytes = await xFile.length();

    Uint8List? bestBytes;
    const maxTargetBytes = 480 * 1024;
    const hardLimitBytes = 500 * 1024;

    for (final q in qualities) {
      final compressed = await FlutterImageCompress.compressWithFile(
        filePath,
        minWidth: targetDim,
        minHeight: targetDim,
        quality: q,
        format: CompressFormat.webp,
        keepExif: false,
      );
      if (compressed != null && compressed.isNotEmpty) {
        bestBytes = Uint8List.fromList(compressed);
        if (bestBytes.lengthInBytes <= maxTargetBytes) {
          break;
        }
      }
    }

    if (bestBytes != null && bestBytes.lengthInBytes > maxTargetBytes) {
      final fallback = await FlutterImageCompress.compressWithFile(
        filePath,
        minWidth: 1440,
        minHeight: 1440,
        quality: 70,
        format: CompressFormat.webp,
        keepExif: false,
      );
      if (fallback != null && fallback.isNotEmpty) {
        bestBytes = Uint8List.fromList(fallback);
      }
    }

    if (bestBytes == null || bestBytes.isEmpty) {
      final raw = await xFile.readAsBytes();
      if (raw.lengthInBytes > hardLimitBytes) {
        throw StateError('IMAGE_TOO_LARGE');
      }
      bestBytes = raw;
    }

    if (bestBytes.lengthInBytes > hardLimitBytes) {
      throw StateError('IMAGE_TOO_LARGE');
    }

    int? width;
    int? height;
    try {
      final codec = await ui.instantiateImageCodec(bestBytes);
      final frame = await codec.getNextFrame();
      width = frame.image.width;
      height = frame.image.height;
      frame.image.dispose();
      codec.dispose();
    } catch (_) {
      // Optional dimensions when running in headless tests
    }

    return CompressedSitePhoto(
      bytes: bestBytes,
      mimeType: 'image/webp',
      originalBytes: originalBytes,
      width: width,
      height: height,
    );
  }
}

final Map<String, Uint8List> _authenticatedMediaCache = {};

void clearAuthenticatedMediaCache([String? url]) {
  if (url != null) {
    _authenticatedMediaCache.remove(url);
  } else {
    _authenticatedMediaCache.clear();
  }
}

class AuthenticatedSitePhoto extends ConsumerStatefulWidget {
  const AuthenticatedSitePhoto({
    super.key,
    required this.mediaUrl,
    this.fit = BoxFit.cover,
    this.borderRadius,
  });

  final String mediaUrl;
  final BoxFit fit;
  final BorderRadius? borderRadius;

  @override
  ConsumerState<AuthenticatedSitePhoto> createState() =>
      _AuthenticatedSitePhotoState();
}

class _AuthenticatedSitePhotoState
    extends ConsumerState<AuthenticatedSitePhoto> {
  Uint8List? _bytes;
  bool _failed = false;

  @override
  void initState() {
    super.initState();
    _loadBytes();
  }

  @override
  void didUpdateWidget(covariant AuthenticatedSitePhoto oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.mediaUrl != widget.mediaUrl) {
      _loadBytes();
    }
  }

  Future<void> _loadBytes() async {
    final cached = _authenticatedMediaCache[widget.mediaUrl];
    if (cached != null) {
      if (mounted) {
        setState(() {
          _bytes = cached;
          _failed = false;
        });
      }
      return;
    }
    try {
      final raw = await ref.read(apiClientProvider).getBytes(widget.mediaUrl);
      final data = Uint8List.fromList(raw);
      if (_authenticatedMediaCache.length >= 60) {
        _authenticatedMediaCache.remove(_authenticatedMediaCache.keys.first);
      }
      _authenticatedMediaCache[widget.mediaUrl] = data;
      if (mounted) {
        setState(() {
          _bytes = data;
          _failed = false;
        });
      }
    } catch (_) {
      if (mounted) {
        setState(() => _failed = true);
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final tokens = context.gTokens;
    Widget child;
    if (_bytes != null) {
      child = Image.memory(
        _bytes!,
        fit: widget.fit,
        gaplessPlayback: true,
        errorBuilder: (_, _, _) => Container(
          color: tokens.surfaceMuted,
          alignment: Alignment.center,
          child: Icon(Icons.broken_image_outlined, color: tokens.textSecondary),
        ),
      );
    } else if (_failed) {
      child = Container(
        color: tokens.surfaceMuted,
        alignment: Alignment.center,
        child: Icon(Icons.image_not_supported_outlined, color: tokens.textSecondary),
      );
    } else {
      child = Container(
        color: tokens.surfaceMuted,
        alignment: Alignment.center,
        child: const SizedBox(
          width: 20,
          height: 20,
          child: CircularProgressIndicator(strokeWidth: 2),
        ),
      );
    }

    if (widget.borderRadius != null) {
      return ClipRRect(borderRadius: widget.borderRadius!, child: child);
    }
    return child;
  }
}

Future<Map<String, dynamic>?> showSiteCameraSheet(
  BuildContext context, {
  required String projectId,
  required String projectName,
  List<SiteMediaCategory>? allowedCategories,
  SiteMediaCategory? initialCategory,
  String? entityId,
  SiteCameraPlatform? platform,
}) {
  return showModalBottomSheet<Map<String, dynamic>>(
    context: context,
    isScrollControlled: true,
    useSafeArea: true,
    backgroundColor: Colors.transparent,
    builder: (_) => SiteCameraSheet(
      projectId: projectId,
      projectName: projectName,
      allowedCategories: allowedCategories,
      initialCategory: initialCategory,
      entityId: entityId,
      platform: platform ?? const SiteCameraPlatform(),
    ),
  );
}

class SiteCameraSheet extends ConsumerStatefulWidget {
  const SiteCameraSheet({
    super.key,
    required this.projectId,
    required this.projectName,
    this.allowedCategories,
    this.initialCategory,
    this.entityId,
    this.platform = const SiteCameraPlatform(),
  });

  final String projectId;
  final String projectName;
  final List<SiteMediaCategory>? allowedCategories;
  final SiteMediaCategory? initialCategory;
  final String? entityId;
  final SiteCameraPlatform platform;

  @override
  ConsumerState<SiteCameraSheet> createState() => _SiteCameraSheetState();
}

class _SiteCameraSheetState extends ConsumerState<SiteCameraSheet> {
  final TextEditingController _captionCtrl = TextEditingController();
  final SpeechToText _stt = SpeechToText();

  late final List<SiteMediaCategory> _categories;
  late SiteMediaCategory _selectedCategory;
  late AppLocale _voiceLocale;

  GeoTagReading? _geo;
  bool _gpsLoading = true;
  bool _picking = false;
  bool _uploading = false;
  bool _listening = false;
  String? _voiceTranscriptLang;
  String? _errorText;
  CompressedSitePhoto? _photo;

  @override
  void initState() {
    super.initState();
    final cats = widget.allowedCategories;
    _categories = (cats == null || cats.isEmpty)
        ? SiteMediaCategory.values
        : cats;
    _selectedCategory =
        (widget.initialCategory != null &&
            _categories.contains(widget.initialCategory))
        ? widget.initialCategory!
        : _categories.first;
    _voiceLocale = ref.read(localeProvider);
    Future.microtask(_acquireGps);
  }

  @override
  void dispose() {
    _stt.cancel();
    _captionCtrl.dispose();
    super.dispose();
  }

  Future<void> _acquireGps() async {
    if (!mounted) return;
    setState(() => _gpsLoading = true);
    try {
      final reading = await widget.platform.fetchGps();
      if (mounted) {
        setState(() {
          _geo = reading;
          _gpsLoading = false;
        });
      }
    } catch (_) {
      if (mounted) {
        setState(() => _gpsLoading = false);
      }
    }
  }

  Future<void> _captureOrPick(ImageSource source) async {
    final isKn = ref.read(localeProvider) == AppLocale.kn;
    setState(() {
      _picking = true;
      _errorText = null;
    });
    try {
      final picked = await widget.platform.pickImage(source);
      if (picked == null) {
        if (mounted) setState(() => _picking = false);
        return;
      }
      final compressed = await widget.platform.compressPhoto(
        picked.path,
        _selectedCategory,
      );
      if (mounted) {
        setState(() {
          _photo = compressed;
          _picking = false;
        });
      }
    } catch (e) {
      if (!mounted) return;
      final code = e.toString();
      setState(() {
        _picking = false;
        _errorText = code.contains('CAMERA_PERMISSION_DENIED')
            ? (isKn
                  ? 'ಕ್ಯಾಮೆರಾ ಅನುಮತಿ ನಿರಾಕರಿಸಲಾಗಿದೆ. ಗ್ಯಾಲರಿಯಿಂದ ಆಯ್ಕೆಮಾಡಿ ಅಥವಾ ಸೆಟ್ಟಿಂಗ್‌ಗಳಲ್ಲಿ ಅನುಮತಿಸಿ.'
                  : 'Camera permission denied. Allow camera access or pick from Gallery.')
            : code.contains('IMAGE_TOO_LARGE')
            ? (isKn
                  ? 'ಫೋಟೋ ಗಾತ್ರ 500 KB ಮಿತಿಯನ್ನು ಮೀರಿದೆ. ದಯವಿಟ್ಟು ಮತ್ತೊಮ್ಮೆ ಸೆರೆಹಿಡಿಯಿರಿ.'
                  : 'Compressed image still exceeds 500 KB limit. Please retake closer to the subject.')
            : (isKn
                  ? 'ಫೋಟೋ ಸಂಸ್ಕರಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ: $e'
                  : 'Could not process photo: $e');
      });
    }
  }

  Future<void> _toggleVoiceDetails() async {
    final isKn = ref.read(localeProvider) == AppLocale.kn;
    if (_listening) {
      await _stt.stop();
      if (mounted) setState(() => _listening = false);
      return;
    }

    var perm = await Permission.microphone.status;
    if (!perm.isGranted) {
      perm = await Permission.microphone.request();
    }
    if (!perm.isGranted) {
      if (mounted) {
        setState(() {
          _errorText = isKn
              ? 'ಧ್ವನಿ ವಿವರಕ್ಕೆ ಮೈಕ್ರೊಫೋನ್ ಅನುಮತಿ ಅಗತ್ಯವಿದೆ.'
              : 'Microphone permission is needed to speak photo details.';
        });
      }
      return;
    }

    final ready = await _stt.initialize(
      onStatus: (status) {
        if (!mounted) return;
        if (status == 'done' || status == 'notListening') {
          setState(() => _listening = false);
        }
      },
      onError: (_) {
        if (mounted) setState(() => _listening = false);
      },
    );
    if (!ready) {
      if (mounted) {
        setState(() {
          _errorText = isKn
              ? 'ಧ್ವನಿ ಗುರುತಿಸುವಿಕೆ ಲಭ್ಯವಿಲ್ಲ. ದಯವಿಟ್ಟು ವಿವರಗಳನ್ನು ಟೈಪ್ ಮಾಡಿ.'
              : 'Voice dictation unavailable on this device. Type details below.';
        });
      }
      return;
    }

    final sttLocaleId = _voiceLocale == AppLocale.kn ? 'kn_IN' : 'en_IN';
    final prefix = _captionCtrl.text.trim();
    setState(() {
      _listening = true;
      _errorText = null;
      _voiceTranscriptLang = _voiceLocale == AppLocale.kn ? 'kn-IN' : 'en-IN';
    });

    await _stt.listen(
      listenOptions: SpeechListenOptions(
        localeId: sttLocaleId,
        listenMode: ListenMode.dictation,
        partialResults: true,
        listenFor: const Duration(seconds: 25),
        pauseFor: const Duration(seconds: 4),
      ),
      onResult: (result) {
        if (!mounted) return;
        final spoken = result.recognizedWords.trim();
        if (spoken.isEmpty) return;
        _captionCtrl.text = prefix.isEmpty ? spoken : '$prefix $spoken';
        _captionCtrl.selection = TextSelection.fromPosition(
          TextPosition(offset: _captionCtrl.text.length),
        );
      },
    );
  }

  Future<void> _upload() async {
    final photo = _photo;
    if (photo == null || _uploading) return;
    final isKn = ref.read(localeProvider) == AppLocale.kn;
    setState(() {
      _uploading = true;
      _errorText = null;
    });

    try {
      final caption = _captionCtrl.text.trim();
      final body = <String, dynamic>{
        'category': _selectedCategory.apiValue,
        if (widget.entityId != null && widget.entityId!.isNotEmpty)
          'entityId': widget.entityId,
        if (caption.isNotEmpty) 'caption': caption,
        'mimeType': photo.mimeType,
        'dataBase64': base64Encode(photo.bytes),
        'width': ?photo.width,
        'height': ?photo.height,
        if (_geo != null) 'latitude': _geo!.latitude,
        if (_geo != null) 'longitude': _geo!.longitude,
        if (_geo?.accuracyM != null) 'geoAccuracyM': _geo!.accuracyM,
        if (_geo != null) 'geoLabel': _geo!.formattedCoords(),
        'capturedAt': DateTime.now().toUtc().toIso8601String(),
        'voiceTranscriptLang': ?_voiceTranscriptLang,
      };
      final res = await ref
          .read(apiClientProvider)
          .post('/api/v1/projects/${widget.projectId}/media', body: body);
      clearAuthenticatedMediaCache();
      if (!mounted) return;
      Navigator.of(context).pop(res);
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _uploading = false;
        _errorText = e is ApiException
            ? (isKn && e.messageKn != null ? e.messageKn! : e.message)
            : (isKn
                  ? 'ಫೋಟೋ ಅಪ್‌ಲೋಡ್ ವಿಫಲವಾಗಿದೆ: $e'
                  : 'Photo upload failed: $e');
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final locale = ref.watch(localeProvider);
    final isKn = locale == AppLocale.kn;
    final tokens = context.gTokens;
    final tt = Theme.of(context).textTheme;
    final bottomInset = MediaQuery.viewInsetsOf(context).bottom;

    return Container(
      decoration: BoxDecoration(
        color: tokens.surfaceRaised,
        borderRadius: const BorderRadius.vertical(top: Radius.circular(20)),
        border: Border(top: BorderSide(color: tokens.hairline)),
      ),
      padding: EdgeInsets.fromLTRB(20, 14, 20, 20 + bottomInset),
      child: SingleChildScrollView(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Center(
              child: Container(
                width: 40,
                height: 4,
                decoration: BoxDecoration(
                  color: tokens.hairline,
                  borderRadius: BorderRadius.circular(2),
                ),
              ),
            ),
            const SizedBox(height: 12),
            Row(
              children: [
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        isKn ? 'ಸೈಟ್ ಕ್ಯಾಮೆರಾ' : 'Site Photo Capture',
                        style: tt.titleMedium?.copyWith(
                          fontWeight: FontWeight.w800,
                          color: tokens.textPrimary,
                        ),
                      ),
                      const SizedBox(height: 2),
                      Text(
                        widget.projectName,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: tt.bodySmall?.copyWith(
                          color: tokens.textSecondary,
                        ),
                      ),
                    ],
                  ),
                ),
                IconButton(
                  onPressed: _uploading ? null : () => Navigator.pop(context),
                  icon: const Icon(Icons.close_rounded),
                ),
              ],
            ),
            const SizedBox(height: 10),

            // Auto GPS Geo-tag status pill
            InkWell(
              onTap: _gpsLoading ? null : _acquireGps,
              borderRadius: BorderRadius.circular(999),
              child: Container(
                padding: const EdgeInsets.symmetric(
                  horizontal: 12,
                  vertical: 8,
                ),
                decoration: BoxDecoration(
                  color: _geo != null
                      ? tokens.success.withValues(alpha: 0.12)
                      : tokens.surfaceMuted,
                  borderRadius: BorderRadius.circular(999),
                  border: Border.all(
                    color: _geo != null
                        ? tokens.success.withValues(alpha: 0.45)
                        : tokens.hairline,
                  ),
                ),
                child: Row(
                  children: [
                    Icon(
                      _gpsLoading
                          ? Icons.gps_not_fixed_rounded
                          : _geo != null
                          ? Icons.location_on_rounded
                          : Icons.location_off_outlined,
                      size: 16,
                      color: _geo != null
                          ? tokens.success
                          : tokens.textSecondary,
                    ),
                    const SizedBox(width: 8),
                    Expanded(
                      child: Text(
                        _gpsLoading
                            ? (isKn
                                  ? 'GPS ಸ್ಥಳ ಪಡೆಯಲಾಗುತ್ತಿದೆ...'
                                  : 'Locating GPS...')
                            : _geo != null
                            ? (isKn
                                  ? 'GPS ದೃಢೀಕೃತ · ${_geo!.formattedCoords()}'
                                  : 'GPS Tagged · ${_geo!.formattedCoords()}')
                            : (isKn
                                  ? 'ಸ್ಥಳ ಲಭ್ಯವಿಲ್ಲ — ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಲು ಟ್ಯಾಪ್ ಮಾಡಿ'
                                  : 'Location off — Tap to retry GPS'),
                        style: TextStyle(
                          fontSize: 12,
                          fontWeight: FontWeight.w600,
                          color: _geo != null
                              ? tokens.success
                              : tokens.textSecondary,
                          fontFeatures: const [FontFeature.tabularFigures()],
                        ),
                      ),
                    ),
                  ],
                ),
              ),
            ),
            const SizedBox(height: 14),

            // 2x2 Category Selector
            Text(
              isKn ? 'ಫೋಟೋ ವರ್ಗ' : 'PHOTO CATEGORY',
              style: TextStyle(
                fontSize: 10.5,
                fontWeight: FontWeight.w800,
                letterSpacing: 1.2,
                color: tokens.textSecondary,
              ),
            ),
            const SizedBox(height: 8),
            GridView.count(
              crossAxisCount: _categories.length == 1 ? 1 : 2,
              crossAxisSpacing: 8,
              mainAxisSpacing: 8,
              childAspectRatio: _categories.length == 1 ? 5.2 : 2.9,
              shrinkWrap: true,
              physics: const NeverScrollableScrollPhysics(),
              children: _categories.map((cat) {
                final selected = _selectedCategory == cat;
                return InkWell(
                  onTap: _uploading
                      ? null
                      : () => setState(() => _selectedCategory = cat),
                  borderRadius: BorderRadius.circular(10),
                  child: Container(
                    padding: const EdgeInsets.symmetric(horizontal: 10),
                    decoration: BoxDecoration(
                      color: selected
                          ? tokens.accentMuted
                          : tokens.surfaceMuted,
                      borderRadius: BorderRadius.circular(10),
                      border: Border.all(
                        color: selected ? tokens.accent : tokens.hairline,
                        width: selected ? 1.5 : 1,
                      ),
                    ),
                    child: Row(
                      children: [
                        Icon(
                          cat.icon,
                          size: 18,
                          color: selected
                              ? tokens.accent
                              : tokens.textSecondary,
                        ),
                        const SizedBox(width: 8),
                        Expanded(
                          child: Text(
                            cat.label(locale),
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: TextStyle(
                              fontSize: 12.5,
                              fontWeight: FontWeight.w700,
                              color: selected
                                  ? tokens.accent
                                  : tokens.textPrimary,
                            ),
                          ),
                        ),
                      ],
                    ),
                  ),
                );
              }).toList(),
            ),
            const SizedBox(height: 14),

            // Capture / Gallery Buttons + Preview
            if (_photo != null) ...[
              Stack(
                children: [
                  ClipRRect(
                    borderRadius: BorderRadius.circular(12),
                    child: Image.memory(
                      _photo!.bytes,
                      height: 190,
                      width: double.infinity,
                      fit: BoxFit.cover,
                    ),
                  ),
                  Positioned(
                    left: 10,
                    bottom: 10,
                    child: Container(
                      padding: const EdgeInsets.symmetric(
                        horizontal: 8,
                        vertical: 4,
                      ),
                      decoration: BoxDecoration(
                        color: const Color(0xCC101113),
                        borderRadius: BorderRadius.circular(6),
                      ),
                      child: Text(
                        '${(_photo!.bytes.lengthInBytes / 1024).round()} KB WebP'
                        '${_photo!.width != null ? ' · ${_photo!.width}×${_photo!.height}' : ''}',
                        style: const TextStyle(
                          color: Color(0xFFF1EDE6),
                          fontSize: 11,
                          fontWeight: FontWeight.w600,
                          fontFeatures: [FontFeature.tabularFigures()],
                        ),
                      ),
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 10),
            ],

            Row(
              children: [
                Expanded(
                  child: FilledButton.icon(
                    onPressed: (_picking || _uploading)
                        ? null
                        : () => _captureOrPick(ImageSource.camera),
                    style: FilledButton.styleFrom(
                      backgroundColor: tokens.accent,
                      foregroundColor: tokens.accentForeground,
                      minimumSize: const Size.fromHeight(48),
                    ),
                    icon: const Icon(Icons.camera_alt_rounded, size: 18),
                    label: Text(
                      _photo != null
                          ? (isKn ? 'ಮತ್ತೆ ತೆಗೆಯಿರಿ' : 'Retake Photo')
                          : (isKn ? 'ಫೋಟೋ ತೆಗೆಯಿರಿ' : 'Take Photo'),
                    ),
                  ),
                ),
                const SizedBox(width: 10),
                Expanded(
                  child: OutlinedButton.icon(
                    onPressed: (_picking || _uploading)
                        ? null
                        : () => _captureOrPick(ImageSource.gallery),
                    style: OutlinedButton.styleFrom(
                      minimumSize: const Size.fromHeight(48),
                    ),
                    icon: const Icon(Icons.photo_library_outlined, size: 18),
                    label: Text(isKn ? 'ಗ್ಯಾಲರಿ' : 'Gallery'),
                  ),
                ),
              ],
            ),
            const SizedBox(height: 14),

            // EN / ಕನ್ನಡ Voice Mic + Details Field
            Row(
              children: [
                Text(
                  isKn ? 'ವಿವರಗಳು / ಟಿಪ್ಪಣಿ' : 'DETAILS / CAPTION',
                  style: TextStyle(
                    fontSize: 10.5,
                    fontWeight: FontWeight.w800,
                    letterSpacing: 1.2,
                    color: tokens.textSecondary,
                  ),
                ),
                const Spacer(),
                SegmentedButton<AppLocale>(
                  style: const ButtonStyle(
                    visualDensity: VisualDensity.compact,
                    tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                  ),
                  segments: const [
                    ButtonSegment(value: AppLocale.en, label: Text('EN')),
                    ButtonSegment(value: AppLocale.kn, label: Text('ಕನ್ನಡ')),
                  ],
                  selected: {_voiceLocale},
                  onSelectionChanged: (sel) {
                    if (sel.isNotEmpty) {
                      setState(() => _voiceLocale = sel.first);
                    }
                  },
                ),
              ],
            ),
            const SizedBox(height: 8),
            Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Expanded(
                  child: TextField(
                    controller: _captionCtrl,
                    minLines: 2,
                    maxLines: 3,
                    decoration: InputDecoration(
                      hintText: isKn
                          ? 'ಉದಾ: ಸ್ಲ್ಯಾಬ್ ಕ್ಯೂರಿಂಗ್ ಪೂರ್ಣಗೊಂಡಿದೆ ಅಥವಾ ಸಿಮೆಂಟ್ ಚಲನ್'
                          : 'e.g. Slab curing completed or cement delivery bill',
                      border: const OutlineInputBorder(),
                    ),
                  ),
                ),
                const SizedBox(width: 8),
                SizedBox(
                  height: 56,
                  child: OutlinedButton.icon(
                    onPressed: _uploading ? null : _toggleVoiceDetails,
                    style: OutlinedButton.styleFrom(
                      backgroundColor: _listening ? tokens.accentMuted : null,
                      foregroundColor: _listening
                          ? tokens.accent
                          : tokens.textPrimary,
                      side: BorderSide(
                        color: _listening ? tokens.accent : tokens.hairline,
                      ),
                    ),
                    icon: Icon(
                      _listening ? Icons.stop_rounded : Icons.mic_rounded,
                      size: 20,
                    ),
                    label: Text(
                      _listening
                          ? (isKn ? 'ನಿಲ್ಲಿಸಿ' : 'Stop')
                          : (isKn ? 'ಮಾತನಾಡಿ' : 'Speak'),
                    ),
                  ),
                ),
              ],
            ),

            if (_errorText != null) ...[
              const SizedBox(height: 10),
              Text(
                _errorText!,
                style: TextStyle(
                  color: tokens.danger,
                  fontSize: 12.5,
                  fontWeight: FontWeight.w600,
                ),
              ),
            ],
            const SizedBox(height: 14),

            FilledButton.icon(
              onPressed: (_photo == null || _uploading) ? null : _upload,
              style: FilledButton.styleFrom(
                backgroundColor: tokens.accent,
                foregroundColor: tokens.accentForeground,
                minimumSize: const Size.fromHeight(50),
              ),
              icon: _uploading
                  ? SizedBox(
                      width: 18,
                      height: 18,
                      child: CircularProgressIndicator(
                        strokeWidth: 2,
                        color: tokens.accentForeground,
                      ),
                    )
                  : const Icon(Icons.cloud_upload_rounded, size: 19),
              label: Text(
                _uploading
                    ? (isKn ? 'ಅಪ್‌ಲೋಡ್ ಆಗುತ್ತಿದೆ...' : 'Uploading HD Photo...')
                    : (isKn ? 'ಫೋಟೋ ಉಳಿಸಿ' : 'Upload Site Photo'),
                style: const TextStyle(fontWeight: FontWeight.w700),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

Future<bool?> showSitePhotoLightbox(
  BuildContext context, {
  required Map<String, dynamic> media,
  bool canDelete = false,
  SiteCameraPlatform? platform,
}) {
  return showDialog<bool>(
    context: context,
    useSafeArea: false,
    builder: (_) => SitePhotoLightbox(
      media: media,
      canDelete: canDelete,
      platform: platform ?? const SiteCameraPlatform(),
    ),
  );
}

class SitePhotoLightbox extends ConsumerStatefulWidget {
  const SitePhotoLightbox({
    super.key,
    required this.media,
    this.canDelete = false,
    this.platform = const SiteCameraPlatform(),
  });

  final Map<String, dynamic> media;
  final bool canDelete;
  final SiteCameraPlatform platform;

  @override
  ConsumerState<SitePhotoLightbox> createState() => _SitePhotoLightboxState();
}

class _SitePhotoLightboxState extends ConsumerState<SitePhotoLightbox> {
  bool _deleting = false;

  String _formatIstTimestamp(String? raw) {
    if (raw == null || raw.trim().isEmpty) return '';
    final parsed = DateTime.tryParse(raw.trim());
    if (parsed == null) return raw;
    final ist = parsed.toUtc().add(const Duration(hours: 5, minutes: 30));
    const months = [
      'Jan',
      'Feb',
      'Mar',
      'Apr',
      'May',
      'Jun',
      'Jul',
      'Aug',
      'Sep',
      'Oct',
      'Nov',
      'Dec',
    ];
    final hour12 = ist.hour % 12 == 0 ? 12 : ist.hour % 12;
    final amPm = ist.hour >= 12 ? 'PM' : 'AM';
    final min = ist.minute.toString().padLeft(2, '0');
    return '${ist.day.toString().padLeft(2, '0')} ${months[ist.month - 1]} ${ist.year}, $hour12:$min $amPm IST';
  }

  Future<void> _deletePhoto() async {
    final isKn = ref.read(localeProvider) == AppLocale.kn;
    final confirm = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text(isKn ? 'ಫೋಟೋ ಅಳಿಸುವುದೇ?' : 'Delete Site Photo?'),
        content: Text(
          isKn
              ? 'ಈ ಫೋಟೋವನ್ನು ಸೈಟ್ ದಾಖಲೆಯಿಂದ ಶಾಶ್ವತವಾಗಿ ಅಳಿಸಲಾಗುತ್ತದೆ.'
              : 'This photo will be removed from this site photo log.',
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx, false),
            child: Text(isKn ? 'ರದ್ದು' : 'Cancel'),
          ),
          FilledButton(
            onPressed: () => Navigator.pop(ctx, true),
            child: Text(isKn ? 'ಅಳಿಸಿ' : 'Delete'),
          ),
        ],
      ),
    );
    if (confirm != true || !mounted) return;

    setState(() => _deleting = true);
    try {
      final mediaId = widget.media['id']?.toString() ?? '';
      final url = widget.media['url']?.toString() ?? '/api/v1/media/$mediaId';
      await ref.read(apiClientProvider).delete('/api/v1/media/$mediaId');
      clearAuthenticatedMediaCache(url);
      if (mounted) Navigator.of(context).pop(true);
    } catch (e) {
      if (mounted) {
        setState(() => _deleting = false);
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text(e.toString())),
        );
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final locale = ref.watch(localeProvider);
    final isKn = locale == AppLocale.kn;
    final media = widget.media;
    final url = media['url']?.toString() ?? '/api/v1/media/${media['id']}';
    final category = SiteMediaCategory.fromApi(media['category'] as String?);
    final caption = media['caption']?.toString().trim() ?? '';
    final uploader = media['uploadedByName']?.toString().trim() ?? '';
    final timestamp = _formatIstTimestamp(
      (media['capturedAt'] as String?) ?? (media['createdAt'] as String?),
    );
    final lat = (media['latitude'] as num?)?.toDouble();
    final lng = (media['longitude'] as num?)?.toDouble();
    final acc = (media['geoAccuracyM'] as num?)?.toDouble();
    final geo = (lat != null && lng != null)
        ? GeoTagReading(latitude: lat, longitude: lng, accuracyM: acc)
        : null;

    return Scaffold(
      backgroundColor: const Color(0xFF0E0F12),
      appBar: AppBar(
        backgroundColor: const Color(0xFF141518),
        foregroundColor: const Color(0xFFF1EDE6),
        title: Text(category.label(locale)),
        actions: [
          if (widget.canDelete)
            IconButton(
              onPressed: _deleting ? null : _deletePhoto,
              icon: const Icon(Icons.delete_outline_rounded),
              tooltip: isKn ? 'ಅಳಿಸಿ' : 'Delete',
            ),
        ],
      ),
      body: Column(
        children: [
          Expanded(
            child: InteractiveViewer(
              minScale: 1,
              maxScale: 4,
              child: Center(
                child: AuthenticatedSitePhoto(
                  mediaUrl: url,
                  fit: BoxFit.contain,
                ),
              ),
            ),
          ),
          SafeArea(
            top: false,
            child: Container(
              width: double.infinity,
              padding: const EdgeInsets.fromLTRB(20, 14, 20, 16),
              decoration: const BoxDecoration(
                color: Color(0xFF16181D),
                border: Border(top: BorderSide(color: Color(0x26FFFFFF))),
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  if (caption.isNotEmpty) ...[
                    Text(
                      caption,
                      style: const TextStyle(
                        color: Color(0xFFF1EDE6),
                        fontSize: 14,
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                    const SizedBox(height: 6),
                  ],
                  Text(
                    [
                      if (uploader.isNotEmpty) uploader,
                      if (timestamp.isNotEmpty) timestamp,
                    ].join(' · '),
                    style: const TextStyle(
                      color: Color(0xFFA7A9AE),
                      fontSize: 12,
                    ),
                  ),
                  if (geo != null) ...[
                    const SizedBox(height: 10),
                    Wrap(
                      spacing: 10,
                      runSpacing: 8,
                      crossAxisAlignment: WrapCrossAlignment.center,
                      children: [
                        Container(
                          padding: const EdgeInsets.symmetric(
                            horizontal: 10,
                            vertical: 5,
                          ),
                          decoration: BoxDecoration(
                            color: const Color(0x2434D399),
                            borderRadius: BorderRadius.circular(999),
                            border: Border.all(
                              color: const Color(0x6634D399),
                            ),
                          ),
                          child: Row(
                            mainAxisSize: MainAxisSize.min,
                            children: [
                              const Icon(
                                Icons.verified_rounded,
                                size: 14,
                                color: Color(0xFF6EE7B7),
                              ),
                              const SizedBox(width: 6),
                              Text(
                                'Geo-Verified · ${media['geoLabel'] ?? geo.formattedCoords()}',
                                style: const TextStyle(
                                  color: Color(0xFFD1FAE5),
                                  fontSize: 11.5,
                                  fontWeight: FontWeight.w600,
                                ),
                              ),
                            ],
                          ),
                        ),
                        TextButton.icon(
                          onPressed: () =>
                              widget.platform.openUrl(geo.googleMapsUri()),
                          style: TextButton.styleFrom(
                            foregroundColor: ImperialNoirColors.brushedBronze,
                          ),
                          icon: const Icon(Icons.map_outlined, size: 16),
                          label: Text(
                            isKn
                                ? 'Google Maps ನಲ್ಲಿ ತೆರೆಯಿರಿ'
                                : 'Open in Google Maps',
                          ),
                        ),
                      ],
                    ),
                  ],
                ],
              ),
            ),
          ),
        ],
      ),
    );
  }
}
