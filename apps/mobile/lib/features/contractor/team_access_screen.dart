import 'package:flutter/services.dart' show Clipboard, ClipboardData;
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../core/auth/auth_helpers.dart';
import '../../core/i18n/app_strings.dart';
import '../../core/network/api_client.dart';
import '../../core/providers/app_providers.dart';
import '../../core/theme/gahariel_theme.dart';
import '../../core/ui/state_views.dart';

class TeamAccessScreen extends ConsumerStatefulWidget {
  const TeamAccessScreen({super.key, this.initialProjectId});

  final String? initialProjectId;

  @override
  ConsumerState<TeamAccessScreen> createState() => _TeamAccessScreenState();
}

class _TeamAccessScreenState extends ConsumerState<TeamAccessScreen> {
  bool _loading = true;
  String? _error;
  String _tradeFilter = 'all';
  List<Map<String, dynamic>> _members = const [];
  List<Map<String, dynamic>> _invitations = const [];
  List<Map<String, dynamic>> _projects = const [];

  @override
  void initState() {
    super.initState();
    Future.microtask(_load);
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    final api = ref.read(apiClientProvider);
    try {
      final results = await Future.wait([
        api.get('/api/v1/workspaces/members'),
        api.get('/api/v1/tenants/invitations'),
        api.get('/api/v1/projects'),
      ]);
      if (!mounted) return;
      setState(() {
        _members = ((results[0]['members'] as List<dynamic>?) ?? const [])
            .whereType<Map<String, dynamic>>()
            .toList();
        _invitations =
            ((results[1]['invitations'] as List<dynamic>?) ?? const [])
                .whereType<Map<String, dynamic>>()
                .where(
                  (inv) =>
                      inv['accepted_at'] == null && inv['revoked_at'] == null,
                )
                .toList();
        _projects = ((results[2]['projects'] as List<dynamic>?) ?? const [])
            .whereType<Map<String, dynamic>>()
            .toList();
        _loading = false;
      });
    } catch (e) {
      if (mounted) {
        setState(() {
          _error = e is ApiException ? e.message : e.toString();
          _loading = false;
        });
      }
    }
  }

  String _roleTitle(String? roleCode, AppLocale locale) {
    final isKn = locale == AppLocale.kn;
    return switch (roleCode) {
      'contractor_owner' => isKn ? 'ಮಾಲೀಕ' : 'Owner',
      'contractor_manager' => isKn ? 'ನಿರ್ವಹಣಾಧಿಕಾರಿ' : 'Ops Manager',
      'supervisor_engineer' => isKn ? 'ಸೈಟ್ ಮೇಲ್ವಿಚಾರಕ' : 'Site Supervisor',
      'customer' => isKn ? 'ಗ್ರಾಹಕ' : 'Customer',
      'worker_subcontractor' => isKn ? 'ಕಾರ್ಮಿಕ' : 'Worker / Crew',
      'supplier' => isKn ? 'ಪೂರೈಕೆದಾರ' : 'Supplier',
      _ => roleCode ?? '',
    };
  }

  Future<void> _openWhatsAppShare({
    required String message,
    String? phoneE164,
  }) async {
    final normalized = phoneE164 != null
        ? normalizePhoneToE164(phoneE164)
        : null;
    final digits = normalized != null
        ? normalized.replaceAll(RegExp(r'\D'), '')
        : '';
    final encoded = Uri.encodeComponent(message);
    final uri = digits.isNotEmpty
        ? Uri.parse('https://wa.me/$digits?text=$encoded')
        : Uri.parse('https://wa.me/?text=$encoded');
    await launchUrl(uri, mode: LaunchMode.externalApplication);
  }

  Future<void> _openInviteSheet() async {
    await showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      useSafeArea: true,
      builder: (_) => _InviteMemberSheet(
        projects: _projects,
        initialProjectId: widget.initialProjectId,
        onCreated: _load,
        onShareWhatsApp: _openWhatsAppShare,
      ),
    );
  }

  Future<void> _assignSite(Map<String, dynamic> member) async {
    final isKn = ref.read(localeProvider) == AppLocale.kn;
    if (_projects.isEmpty) return;
    String selectedProjectId = _projects.first['id'].toString();
    final picked = await showDialog<String>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setDialogState) => AlertDialog(
          title: Text(isKn ? 'ಸೈಟ್ ನಿಯೋಜಿಸಿ' : 'Assign Construction Site'),
          content: DropdownButtonFormField<String>(
            initialValue: selectedProjectId,
            items: _projects
                .map(
                  (p) => DropdownMenuItem(
                    value: p['id'].toString(),
                    child: Text('${p['name']} (${p['code'] ?? ''})'),
                  ),
                )
                .toList(),
            onChanged: (v) {
              if (v != null) setDialogState(() => selectedProjectId = v);
            },
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.pop(ctx),
              child: Text(isKn ? 'ರದ್ದು' : 'Cancel'),
            ),
            FilledButton(
              onPressed: () => Navigator.pop(ctx, selectedProjectId),
              child: Text(isKn ? 'ನಿಯೋಜಿಸಿ' : 'Assign Site'),
            ),
          ],
        ),
      ),
    );
    if (picked == null) return;
    try {
      await ref
          .read(apiClientProvider)
          .post(
            '/api/v1/workspaces/members/${member['id']}/assign-site',
            body: {'projectId': picked},
          );
      await _load();
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text(e.toString())),
        );
      }
    }
  }

  Future<void> _editWorkerTrade(Map<String, dynamic> member) async {
    final isKn = ref.read(localeProvider) == AppLocale.kn;
    var selectedTrade = (member['tradeCode'] as String?) ?? 'mason';
    if (!kStandardInviteTrades.any((t) => t.code == selectedTrade)) {
      selectedTrade = 'other';
    }
    final customCtrl = TextEditingController(
      text: (member['tradeCustomLabel'] as String?) ?? '',
    );

    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setDialogState) => AlertDialog(
          title: Text(isKn ? 'ಕೆಲಸದ ವಿಧ ಬದಲಿಸಿ' : 'Edit Worker Trade'),
          content: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              DropdownButtonFormField<String>(
                initialValue: selectedTrade,
                items: kStandardInviteTrades
                    .map(
                      (t) => DropdownMenuItem(
                        value: t.code,
                        child: Text(
                          t.label(isKn ? AppLocale.kn : AppLocale.en),
                        ),
                      ),
                    )
                    .toList(),
                onChanged: (v) {
                  if (v != null) setDialogState(() => selectedTrade = v);
                },
              ),
              if (selectedTrade == 'other') ...[
                const SizedBox(height: 12),
                TextField(
                  controller: customCtrl,
                  decoration: InputDecoration(
                    labelText: isKn ? 'ವಿಶೇಷ ಕೌಶಲ್ಯ' : 'Custom Trade Label',
                    border: const OutlineInputBorder(),
                  ),
                ),
              ],
            ],
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.pop(ctx, false),
              child: Text(isKn ? 'ರದ್ದು' : 'Cancel'),
            ),
            FilledButton(
              onPressed: () => Navigator.pop(ctx, true),
              child: Text(isKn ? 'ಉಳಿಸಿ' : 'Save Trade'),
            ),
          ],
        ),
      ),
    );
    if (ok != true) return;
    try {
      await ref
          .read(apiClientProvider)
          .patch(
            '/api/v1/workspaces/members/${member['id']}/trade',
            body: {
              'tradeCode': selectedTrade,
              if (selectedTrade == 'other' && customCtrl.text.trim().isNotEmpty)
                'tradeCustomLabel': customCtrl.text.trim(),
            },
          );
      await _load();
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text(e.toString())),
        );
      }
    }
  }

  Future<void> _generateResetLink(Map<String, dynamic> member) async {
    final isKn = ref.read(localeProvider) == AppLocale.kn;
    final api = ref.read(apiClientProvider);
    try {
      final resp = await api.post(
        '/api/v1/workspaces/members/${member['id']}/reset-link',
        body: {},
      );
      final resetPath = resp['resetPath'] as String? ?? '/recover';
      final fullUrl = '${api.baseUrl}$resetPath';
      final displayName =
          resp['displayName'] as String? ??
          member['displayName'] as String? ??
          'Team Member';
      final phone =
          resp['phoneE164'] as String? ?? member['phoneE164'] as String?;
      if (!mounted) return;
      await showDialog<void>(
        context: context,
        builder: (ctx) => AlertDialog(
          title: Text(isKn ? 'ಪಾಸ್‌ವರ್ಡ್ ಮರುಹೊಂದಿಸುವ ಲಿಂಕ್' : 'Reset Link Ready'),
          content: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                isKn
                    ? '$displayName ಅವರಿಗೆ ಪಾಸ್‌ವರ್ಡ್ ಮರುಹೊಂದಿಸಲು ಈ ಲಿಂಕ್ ಕಳುಹಿಸಿ:'
                    : 'Share this single-use recovery link with $displayName:',
              ),
              const SizedBox(height: 10),
              SelectableText(
                fullUrl,
                style: const TextStyle(
                  fontSize: 12,
                  fontWeight: FontWeight.w600,
                ),
              ),
            ],
          ),
          actions: [
            TextButton.icon(
              onPressed: () {
                Clipboard.setData(ClipboardData(text: fullUrl));
                ScaffoldMessenger.of(context).showSnackBar(
                  SnackBar(
                    content: Text(isKn ? 'ಲಿಂಕ್ ಕಾಪಿ ಆಗಿದೆ' : 'Copied link'),
                  ),
                );
              },
              icon: const Icon(Icons.copy_rounded, size: 17),
              label: Text(isKn ? 'ಕಾಪಿ' : 'Copy Link'),
            ),
            FilledButton.icon(
              onPressed: () => _openWhatsAppShare(
                phoneE164: phone,
                message: isKn
                    ? 'ಗಹಾರಿಯೆಲ್ ಪಾಸ್‌ವರ್ಡ್ ಮರುಹೊಂದಿಸುವ ಲಿಂಕ್ ($displayName): $fullUrl'
                    : 'Gahariel password reset link for $displayName: $fullUrl',
              ),
              icon: const Icon(Icons.chat_bubble_outline_rounded, size: 17),
              label: const Text('WhatsApp'),
            ),
          ],
        ),
      );
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text(e.toString())),
        );
      }
    }
  }

  Future<void> _revokeInvitation(String inviteId) async {
    try {
      await ref
          .read(apiClientProvider)
          .post('/api/v1/tenants/invitations/$inviteId/revoke', body: {});
      await _load();
    } catch (e) {
      if (mounted) {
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
    final tokens = context.gTokens;
    final tt = Theme.of(context).textTheme;

    final filteredMembers = _tradeFilter == 'all'
        ? _members
        : _members
              .where((m) => (m['tradeCode'] as String?) == _tradeFilter)
              .toList();

    return Scaffold(
      appBar: AppBar(
        title: Text(isKn ? 'ತಂಡ ಮತ್ತು ಪ್ರವೇಶ' : 'Team & Access'),
        actions: [
          Padding(
            padding: const EdgeInsets.only(right: 12),
            child: FilledButton.icon(
              onPressed: _openInviteSheet,
              style: FilledButton.styleFrom(
                backgroundColor: tokens.accent,
                foregroundColor: tokens.accentForeground,
              ),
              icon: const Icon(Icons.person_add_alt_1_rounded, size: 17),
              label: Text(isKn ? '+ ಆಹ್ವಾನಿಸಿ' : '+ Invite Member'),
            ),
          ),
        ],
      ),
      body: _loading
          ? ListView(
              padding: const EdgeInsets.all(20),
              children: const [
                GaharielSkeletonCard(lines: 3),
                SizedBox(height: 12),
                GaharielSkeletonCard(lines: 3),
              ],
            )
          : _error != null
          ? GaharielErrorState(
              message: _error!,
              retryLabel: isKn ? 'ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ' : 'Retry',
              onRetry: _load,
            )
          : RefreshIndicator(
              onRefresh: _load,
              child: ListView(
                padding: const EdgeInsets.fromLTRB(20, 14, 20, 32),
                children: [
                  SingleChildScrollView(
                    scrollDirection: Axis.horizontal,
                    child: Row(
                      children: [
                        ChoiceChip(
                          label: Text(isKn ? 'ಎಲ್ಲಾ ಸದಸ್ಯರು' : 'All Team'),
                          selected: _tradeFilter == 'all',
                          onSelected: (_) =>
                              setState(() => _tradeFilter = 'all'),
                        ),
                        const SizedBox(width: 8),
                        for (final trade in kStandardInviteTrades.take(6)) ...[
                          ChoiceChip(
                            label: Text(trade.label(locale)),
                            selected: _tradeFilter == trade.code,
                            onSelected: (_) =>
                                setState(() => _tradeFilter = trade.code),
                          ),
                          const SizedBox(width: 8),
                        ],
                      ],
                    ),
                  ),
                  const SizedBox(height: 16),

                  Text(
                    isKn
                        ? 'ಸಕ್ರಿಯ ತಂಡ (${filteredMembers.length})'
                        : 'ACTIVE SITE TEAM (${filteredMembers.length})',
                    style: tt.labelSmall?.copyWith(color: tokens.accent),
                  ),
                  const SizedBox(height: 8),
                  if (filteredMembers.isEmpty)
                    GaharielEmptyState(
                      icon: Icons.groups_outlined,
                      title: isKn ? 'ಸದಸ್ಯರಿಲ್ಲ' : 'No team members match',
                      subtitle: isKn
                          ? 'ಮೇಲಿನ ಬಟನ್ ಒತ್ತಿ ನಿಮ್ಮ ತಂಡವನ್ನು ಆಹ್ವಾನಿಸಿ.'
                          : 'Tap + Invite Member above to invite supervisors, crew, homeowners, or suppliers.',
                    )
                  else
                    for (final m in filteredMembers)
                      _buildMemberCard(m, locale, isKn, tokens),

                  const SizedBox(height: 22),
                  Text(
                    isKn
                        ? 'ಬಾಕಿ ಆಹ್ವಾನಗಳು (${_invitations.length})'
                        : 'PENDING INVITATIONS (${_invitations.length})',
                    style: tt.labelSmall?.copyWith(color: tokens.accent),
                  ),
                  const SizedBox(height: 8),
                  if (_invitations.isEmpty)
                    Text(
                      isKn
                          ? 'ಯಾವುದೇ ಬಾಕಿ ಆಹ್ವಾನಗಳಿಲ್ಲ.'
                          : 'No pending invitations.',
                      style: tt.bodySmall?.copyWith(color: tokens.textSecondary),
                    )
                  else
                    for (final inv in _invitations)
                      _buildInvitationCard(inv, locale, isKn, tokens),
                ],
              ),
            ),
    );
  }

  Widget _buildMemberCard(
    Map<String, dynamic> m,
    AppLocale locale,
    bool isKn,
    GaharielTokens tokens,
  ) {
    final displayName = m['displayName'] as String? ?? 'Member';
    final phone = m['phoneE164'] as String?;
    final email = m['email'] as String?;
    final contactText = (phone != null && phone.isNotEmpty)
        ? formatIndianPhoneDisplay(phone)
        : (email ?? '');
    final roleCode = m['roleCode'] as String? ?? '';
    final tradeLabel = formatWorkerTradeDisplay(
      m['tradeCode'] as String?,
      m['tradeCustomLabel'] as String?,
      locale,
    );
    final assignedSites = ((m['assignedSites'] as List<dynamic>?) ?? const [])
        .whereType<Map<String, dynamic>>()
        .toList();

    return Container(
      margin: const EdgeInsets.only(bottom: 10),
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: tokens.surfaceRaised,
        borderRadius: BorderRadius.circular(14),
        border: Border.all(color: tokens.hairline),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      displayName,
                      style: TextStyle(
                        fontWeight: FontWeight.w700,
                        fontSize: 15,
                        color: tokens.textPrimary,
                      ),
                    ),
                    if (contactText.isNotEmpty)
                      Text(
                        contactText,
                        style: TextStyle(
                          fontSize: 12.5,
                          color: tokens.textSecondary,
                        ),
                      ),
                  ],
                ),
              ),
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
                decoration: BoxDecoration(
                  color: tokens.accentMuted,
                  borderRadius: BorderRadius.circular(6),
                ),
                child: Text(
                  _roleTitle(roleCode, locale),
                  style: TextStyle(
                    fontSize: 11,
                    fontWeight: FontWeight.w700,
                    color: tokens.accent,
                  ),
                ),
              ),
            ],
          ),
          if (tradeLabel.isNotEmpty || assignedSites.isNotEmpty) ...[
            const SizedBox(height: 8),
            Wrap(
              spacing: 6,
              runSpacing: 6,
              children: [
                if (tradeLabel.isNotEmpty)
                  Chip(
                    visualDensity: VisualDensity.compact,
                    label: Text(
                      tradeLabel,
                      style: const TextStyle(fontSize: 11.5),
                    ),
                  ),
                for (final site in assignedSites)
                  Chip(
                    visualDensity: VisualDensity.compact,
                    label: Text(
                      site['projectName'] as String? ??
                          site['projectCode'] as String? ??
                          'Site',
                      style: const TextStyle(fontSize: 11.5),
                    ),
                  ),
              ],
            ),
          ],
          const SizedBox(height: 8),
          Wrap(
            spacing: 8,
            runSpacing: 4,
            children: [
              OutlinedButton.icon(
                onPressed: () => _assignSite(m),
                icon: const Icon(Icons.domain_add_outlined, size: 15),
                label: Text(isKn ? 'ಸೈಟ್ ನೀಡಿ' : 'Assign Site'),
              ),
              if (roleCode == 'worker_subcontractor')
                OutlinedButton.icon(
                  onPressed: () => _editWorkerTrade(m),
                  icon: const Icon(Icons.engineering_outlined, size: 15),
                  label: Text(isKn ? 'ಕೆಲಸ ಬದಲಿಸಿ' : 'Edit Trade'),
                ),
              OutlinedButton.icon(
                onPressed: () => _generateResetLink(m),
                icon: const Icon(Icons.key_outlined, size: 15),
                label: Text(isKn ? 'ಪಾಸ್‌ವರ್ಡ್ ಲಿಂಕ್' : 'Reset Link'),
              ),
            ],
          ),
        ],
      ),
    );
  }

  Widget _buildInvitationCard(
    Map<String, dynamic> inv,
    AppLocale locale,
    bool isKn,
    GaharielTokens tokens,
  ) {
    final roleCode = inv['role_code'] as String? ?? '';
    final recipient =
        (inv['recipient_name'] as String?) ??
        (inv['target_phone_e164'] as String?) ??
        (inv['target_email'] as String?) ??
        _roleTitle(roleCode, locale);
    final projectName = inv['project_name'] as String?;
    final tradeLabel = formatWorkerTradeDisplay(
      inv['trade_code'] as String?,
      inv['trade_custom_label'] as String?,
      locale,
    );

    return Container(
      margin: const EdgeInsets.only(bottom: 8),
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(
        color: tokens.surfaceMuted,
        borderRadius: BorderRadius.circular(12),
        border: Border.all(color: tokens.hairline),
      ),
      child: Row(
        children: [
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  recipient,
                  style: TextStyle(
                    fontWeight: FontWeight.w700,
                    color: tokens.textPrimary,
                  ),
                ),
                const SizedBox(height: 2),
                Text(
                  [
                    _roleTitle(roleCode, locale),
                    ?projectName,
                    if (tradeLabel.isNotEmpty) tradeLabel,
                  ].join(' · '),
                  style: TextStyle(fontSize: 12, color: tokens.textSecondary),
                ),
              ],
            ),
          ),
          TextButton(
            onPressed: () => _revokeInvitation(inv['id'].toString()),
            child: Text(isKn ? 'ರದ್ದು' : 'Revoke'),
          ),
        ],
      ),
    );
  }
}

class _InviteMemberSheet extends ConsumerStatefulWidget {
  const _InviteMemberSheet({
    required this.projects,
    required this.onCreated,
    required this.onShareWhatsApp,
    this.initialProjectId,
  });

  final List<Map<String, dynamic>> projects;
  final String? initialProjectId;
  final Future<void> Function() onCreated;
  final Future<void> Function({required String message, String? phoneE164})
  onShareWhatsApp;

  @override
  ConsumerState<_InviteMemberSheet> createState() => _InviteMemberSheetState();
}

class _InviteMemberSheetState extends ConsumerState<_InviteMemberSheet> {
  final TextEditingController _nameCtrl = TextEditingController();
  final TextEditingController _phoneCtrl = TextEditingController();
  final TextEditingController _customTradeCtrl = TextEditingController();

  String _roleCode = 'supervisor_engineer';
  String? _projectId;
  String _tradeCode = 'mason';
  bool _submitting = false;
  String? _error;
  Map<String, dynamic>? _generatedInvite;

  @override
  void initState() {
    super.initState();
    _projectId =
        widget.initialProjectId ??
        (widget.projects.isNotEmpty
            ? widget.projects.first['id'].toString()
            : null);
  }

  @override
  void dispose() {
    _nameCtrl.dispose();
    _phoneCtrl.dispose();
    _customTradeCtrl.dispose();
    super.dispose();
  }

  bool get _requiresSite =>
      _roleCode == 'supervisor_engineer' ||
      _roleCode == 'customer' ||
      _roleCode == 'worker_subcontractor';

  Future<void> _submit() async {
    final isKn = ref.read(localeProvider) == AppLocale.kn;
    if (_requiresSite && (_projectId == null || _projectId!.isEmpty)) {
      setState(
        () => _error = isKn
            ? 'ಈ ಪಾತ್ರಕ್ಕೆ ದಯವಿಟ್ಟು ಸೈಟ್ ಆಯ್ಕೆಮಾಡಿ.'
            : 'Please select a construction site for this role.',
      );
      return;
    }

    final rawPhone = _phoneCtrl.text.trim();
    String? normalizedPhone;
    if (rawPhone.isNotEmpty) {
      normalizedPhone = normalizePhoneToE164(rawPhone);
      if (normalizedPhone == null) {
        setState(
          () => _error = isKn
              ? 'ದಯವಿಟ್ಟು ಮಾನ್ಯ 10-ಅಂಕಿಯ +91 ಮೊಬೈಲ್ ಸಂಖ್ಯೆಯನ್ನು ನಮೂದಿಸಿ.'
              : 'Enter a valid 10-digit +91 mobile number.',
        );
        return;
      }
    }

    setState(() {
      _submitting = true;
      _error = null;
    });

    try {
      final api = ref.read(apiClientProvider);
      final resp = await api.post(
        '/api/v1/tenants/invitations',
        body: {
          'roleCode': _roleCode,
          if (_projectId != null && _projectId!.isNotEmpty)
            'projectId': _projectId,
          if (_nameCtrl.text.trim().isNotEmpty)
            'recipientName': _nameCtrl.text.trim(),
          'targetPhone': ?normalizedPhone,
          if (_roleCode == 'worker_subcontractor') 'tradeCode': _tradeCode,
          if (_roleCode == 'worker_subcontractor' &&
              _tradeCode == 'other' &&
              _customTradeCtrl.text.trim().isNotEmpty)
            'tradeCustomLabel': _customTradeCtrl.text.trim(),
          'expiresInHours': 168,
        },
      );
      if (!mounted) return;
      setState(() {
        _submitting = false;
        _generatedInvite = resp;
      });
      await widget.onCreated();
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _submitting = false;
        _error = e is ApiException ? e.message : e.toString();
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final locale = ref.watch(localeProvider);
    final isKn = locale == AppLocale.kn;
    final tokens = context.gTokens;
    final api = ref.read(apiClientProvider);
    final bottomInset = MediaQuery.viewInsetsOf(context).bottom;

    final roleOptions = [
      (
        'supervisor_engineer',
        isKn ? 'ಸೈಟ್ ಮೇಲ್ವಿಚಾರಕ' : 'Site Supervisor',
      ),
      ('customer', isKn ? 'ಗ್ರಾಹಕ' : 'Customer / Homeowner'),
      ('worker_subcontractor', isKn ? 'ಕಾರ್ಮಿಕ / ತಂಡ' : 'Worker / Crew'),
      ('supplier', isKn ? 'ಪೂರೈಕೆದಾರ' : 'Material Supplier'),
      ('contractor_manager', isKn ? 'ಆಪ್ಸ್ ಮ್ಯಾನೇಜರ್' : 'Operations Manager'),
    ];

    if (_generatedInvite != null) {
      final inv = _generatedInvite!;
      final invitePath = inv['invitePath'] as String? ?? '';
      final inviteUrl = '${api.baseUrl}$invitePath';
      final siteName = inv['projectName'] as String? ?? '';
      final phone = inv['targetPhone'] as String?;
      final msg = isKn
          ? 'ಗಹಾರಿಯೆಲ್ ಸೈಟ್ ಆಹ್ವಾನ${siteName.isNotEmpty ? ' ($siteName)' : ''}: ಸೇರ್ಪಡೆಯಾಗಲು ಈ ಲಿಂಕ್ ತೆರೆಯಿರಿ: $inviteUrl'
          : 'You are invited to Gahariel${siteName.isNotEmpty ? ' ($siteName)' : ''}. Open this link to join: $inviteUrl';

      return Padding(
        padding: EdgeInsets.fromLTRB(20, 20, 20, 24 + bottomInset),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Row(
              children: [
                Icon(Icons.check_circle_rounded, color: tokens.success),
                const SizedBox(width: 8),
                Expanded(
                  child: Text(
                    isKn ? 'ಆಹ್ವಾನ ಲಿಂಕ್ ಸಿದ್ಧವಾಗಿದೆ' : 'Invite Link Ready',
                    style: TextStyle(
                      fontSize: 18,
                      fontWeight: FontWeight.w800,
                      color: tokens.textPrimary,
                    ),
                  ),
                ),
                IconButton(
                  onPressed: () => Navigator.pop(context),
                  icon: const Icon(Icons.close_rounded),
                ),
              ],
            ),
            const SizedBox(height: 12),
            Container(
              padding: const EdgeInsets.all(12),
              decoration: BoxDecoration(
                color: tokens.surfaceMuted,
                borderRadius: BorderRadius.circular(10),
                border: Border.all(color: tokens.hairline),
              ),
              child: SelectableText(
                inviteUrl,
                style: const TextStyle(
                  fontSize: 12.5,
                  fontWeight: FontWeight.w600,
                ),
              ),
            ),
            const SizedBox(height: 14),
            Row(
              children: [
                Expanded(
                  child: OutlinedButton.icon(
                    onPressed: () {
                      Clipboard.setData(ClipboardData(text: inviteUrl));
                      ScaffoldMessenger.of(context).showSnackBar(
                        SnackBar(
                          content: Text(
                            isKn ? 'ಲಿಂಕ್ ಕಾಪಿ ಆಗಿದೆ' : 'Invite link copied',
                          ),
                        ),
                      );
                    },
                    icon: const Icon(Icons.copy_rounded, size: 17),
                    label: Text(isKn ? 'ಲಿಂಕ್ ಕಾಪಿ' : 'Copy Link'),
                  ),
                ),
                const SizedBox(width: 10),
                Expanded(
                  child: FilledButton.icon(
                    onPressed: () => widget.onShareWhatsApp(
                      message: msg,
                      phoneE164: phone,
                    ),
                    style: FilledButton.styleFrom(
                      backgroundColor: const Color(0xFF1E6B47),
                      foregroundColor: Colors.white,
                    ),
                    icon: const Icon(Icons.chat_rounded, size: 17),
                    label: Text(isKn ? 'WhatsApp' : 'Share WhatsApp'),
                  ),
                ),
              ],
            ),
            const SizedBox(height: 8),
            TextButton(
              onPressed: () => setState(() => _generatedInvite = null),
              child: Text(isKn ? 'ಮತ್ತೊಂದು ಆಹ್ವಾನ ರಚಿಸಿ' : 'Create Another Invite'),
            ),
          ],
        ),
      );
    }

    return Padding(
      padding: EdgeInsets.fromLTRB(20, 16, 20, 20 + bottomInset),
      child: SingleChildScrollView(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Text(
              isKn ? 'ತಂಡದ ಸದಸ್ಯರನ್ನು ಆಹ್ವಾನಿಸಿ' : 'Invite Team Member',
              style: TextStyle(
                fontSize: 18,
                fontWeight: FontWeight.w800,
                color: tokens.textPrimary,
              ),
            ),
            const SizedBox(height: 12),
            Wrap(
              spacing: 8,
              runSpacing: 8,
              children: roleOptions.map((opt) {
                final selected = _roleCode == opt.$1;
                return ChoiceChip(
                  label: Text(opt.$2),
                  selected: selected,
                  onSelected: (_) => setState(() => _roleCode = opt.$1),
                );
              }).toList(),
            ),
            const SizedBox(height: 12),
            if (widget.projects.isNotEmpty)
              DropdownButtonFormField<String?>(
                initialValue: _projectId,
                decoration: InputDecoration(
                  labelText: _requiresSite
                      ? (isKn
                            ? 'ನಿರ್ಮಾಣ ಸೈಟ್ (ಅಗತ್ಯವಿದೆ)'
                            : 'Construction Site (Required)')
                      : (isKn
                            ? 'ನಿರ್ಮಾಣ ಸೈಟ್ (ಐಚ್ಛಿಕ)'
                            : 'Construction Site (Optional)'),
                  border: const OutlineInputBorder(),
                ),
                items: [
                  if (!_requiresSite)
                    DropdownMenuItem<String?>(
                      value: null,
                      child: Text(isKn ? 'ಕಂಪನಿ-ವ್ಯಾಪ್ತಿ' : 'Company-wide'),
                    ),
                  for (final p in widget.projects)
                    DropdownMenuItem<String?>(
                      value: p['id'].toString(),
                      child: Text('${p['name']} (${p['code'] ?? ''})'),
                    ),
                ],
                onChanged: (v) => setState(() => _projectId = v),
              ),
            if (_roleCode == 'worker_subcontractor') ...[
              const SizedBox(height: 12),
              DropdownButtonFormField<String>(
                initialValue: _tradeCode,
                decoration: InputDecoration(
                  labelText: isKn ? 'ಕೆಲಸದ ವಿಧ' : 'Trade Specialization',
                  border: const OutlineInputBorder(),
                ),
                items: kStandardInviteTrades
                    .map(
                      (t) => DropdownMenuItem(
                        value: t.code,
                        child: Text(t.label(locale)),
                      ),
                    )
                    .toList(),
                onChanged: (v) {
                  if (v != null) setState(() => _tradeCode = v);
                },
              ),
              if (_tradeCode == 'other') ...[
                const SizedBox(height: 10),
                TextField(
                  controller: _customTradeCtrl,
                  decoration: InputDecoration(
                    labelText: isKn
                        ? 'ವಿಶೇಷ ಕೆಲಸದ ಹೆಸರು'
                        : 'Custom Trade (e.g. Waterproofing)',
                    border: const OutlineInputBorder(),
                  ),
                ),
              ],
            ],
            const SizedBox(height: 12),
            TextField(
              controller: _nameCtrl,
              decoration: InputDecoration(
                labelText: isKn ? 'ಹೆಸರು (ಐಚ್ಛಿಕ)' : 'Recipient Name (Optional)',
                border: const OutlineInputBorder(),
              ),
            ),
            const SizedBox(height: 12),
            TextField(
              controller: _phoneCtrl,
              keyboardType: TextInputType.phone,
              decoration: InputDecoration(
                labelText: isKn
                    ? 'ಮೊಬೈಲ್ ಸಂಖ್ಯೆ +91 (ಐಚ್ಛಿಕ)'
                    : 'Mobile Number +91 (Optional for WhatsApp)',
                hintText: '+91 98765 43210',
                border: const OutlineInputBorder(),
              ),
            ),
            if (_error != null) ...[
              const SizedBox(height: 10),
              Text(
                _error!,
                style: TextStyle(color: tokens.danger, fontSize: 12.5),
              ),
            ],
            const SizedBox(height: 14),
            FilledButton.icon(
              onPressed: _submitting ? null : _submit,
              style: FilledButton.styleFrom(
                backgroundColor: tokens.accent,
                foregroundColor: tokens.accentForeground,
                minimumSize: const Size.fromHeight(48),
              ),
              icon: const Icon(Icons.link_rounded, size: 18),
              label: Text(
                _submitting
                    ? (isKn ? 'ರಚಿಸಲಾಗುತ್ತಿದೆ...' : 'Creating Invite...')
                    : (isKn
                          ? 'ಆಹ್ವಾನ ಲಿಂಕ್ ರಚಿಸಿ'
                          : 'Generate Invitation Link'),
              ),
            ),
          ],
        ),
      ),
    );
  }
}
