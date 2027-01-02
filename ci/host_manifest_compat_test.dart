import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:reaprime/src/plugins/plugin_compatibility.dart';
import 'package:reaprime/src/plugins/plugin_package.dart';

/// Every staged fixture, with the minimum host version its channel manifest
/// must declare. The source tree and GitHub archive carry the fork-channel
/// manifest (0.9.3); the release ZIP is the upstream artefact (0.9.2).
const fixtures = {
  'repository root': ('E64_PACKAGE', '0.9.3'),
  'local ZIP extraction': ('E64_LOCAL_PACKAGE', '0.9.2'),
  'GitHub archive extraction': ('E64_GITHUB_PACKAGE', '0.9.3'),
};

void main() {
  for (final entry in fixtures.entries) {
    final (env, minimum) = entry.value;
    test('current upstream Decaid accepts ${entry.key}', () {
      final path = Platform.environment[env];
      expect(path, isNotNull);
      final package = resolvePluginPackage(Directory(path!), hostVersion: '0.9.6');
      expect(package.manifest.id, 'mahlkoenig-e64.reaplugin');
      expect(package.manifest.version, '0.8.3');
      expect(package.manifest.minDecaidVersion, minimum);
      final drivers = {
        for (final driver in package.manifest.drivers) driver.id: driver,
      };
      expect(drivers.keys, unorderedEquals(['e64', 'e64-control']));
      final readOnly = drivers['e64']!;
      expect(readOnly.type.name, 'grinder');
      expect(readOnly.grinderCapabilities, isEmpty);
      final control = drivers['e64-control']!;
      expect(control.type.name, 'grinder');
      expect(
        control.grinderCapabilities.map((value) => value.name),
        unorderedEquals(['startStop', 'grindSetting']),
      );
      for (final driver in drivers.values) {
        expect(driver.grinderObservations.map((value) => value.name), [
          'setting',
        ]);
        expect(driver.surfaces.single.role, 'diagnostics');
        expect(driver.surfaces.single.endpoint, 'e64-diagnostics');
      }
    });

    test('${entry.key} enforces minDecaidVersion $minimum with the host message',
        () {
      final path = Platform.environment[env];
      expect(path, isNotNull);
      final directory = Directory(path!);
      // The declared minimum itself is accepted.
      final accepted = resolvePluginPackage(directory, hostVersion: minimum);
      expect(accepted.manifest.minDecaidVersion, minimum);
      // A newer stable host is accepted too.
      expect(
        resolvePluginPackage(directory, hostVersion: '0.9.6').manifest.version,
        '0.8.3',
      );
      // The unversioned local development build bypasses only the comparison.
      expect(
        resolvePluginPackage(directory, hostVersion: '0.0.0-dev')
            .manifest
            .minDecaidVersion,
        minimum,
      );
      // Exactly one patch below the minimum is refused with the actionable
      // message upstream Decaid builds from plugin_compatibility.dart.
      final parts = minimum.split('.').map(int.parse).toList();
      final previous = '${parts[0]}.${parts[1]}.${parts[2] - 1}';
      expect(
        () => resolvePluginPackage(directory, hostVersion: previous),
        throwsA(
          isA<PluginIncompatibleException>()
              .having((error) => error.minDecaidVersion, 'minDecaidVersion', minimum)
              .having((error) => error.hostVersion, 'hostVersion', previous)
              .having(
                (error) => error.toString(),
                'message',
                'This plugin requires Decaid $minimum or later. '
                    'You are running $previous.',
              ),
        ),
      );
    });
  }
}
