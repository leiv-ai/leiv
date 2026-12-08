// Kontrollerer bare tilgangslisten til én prøvepost i Mac-oppgraderingen.
#import <Foundation/Foundation.h>
#import <Security/Security.h>

// Apples security-verktøy bruker denne eksporterte funksjonen for å sammenligne en signert fil med en oppføring.
// Grensesnitt: https://github.com/apple-oss-distributions/Security/blob/main/OSX/libsecurity_keychain/lib/SecTrustedApplicationPriv.h
extern OSStatus SecTrustedApplicationValidateWithPath(SecTrustedApplicationRef program, const char *sti);

static int avslag(const char *grunn) {
  fprintf(stderr, "Kontroll av tilgangslisten: %s\n", grunn);
  return 1;
}

static int sjekkListe(SecAccessRef tilgang, const char *app, const char *node) {
  CFArrayRef alle = NULL;
  if (SecAccessCopyACLList(tilgang, &alle) != errSecSuccess || !alle) return avslag("Kunne ikke lese listen.");
  BOOL appTillatt = NO;
  for (id rad in CFBridgingRelease(alle)) {
    SecACLRef regel = (__bridge SecACLRef)rad;
    NSArray *handlinger = CFBridgingRelease(SecACLCopyAuthorizations(regel));
    if (!handlinger) return avslag("Kunne ikke lese hva regelen gjelder.");
    if (![handlinger containsObject:(__bridge NSString *)kSecACLAuthorizationDecrypt] &&
        ![handlinger containsObject:(__bridge NSString *)kSecACLAuthorizationAny]) continue;

    CFArrayRef liste = NULL;
    CFStringRef navn = NULL;
    SecKeychainPromptSelector valg;
    if (SecACLCopyContents(regel, &liste, &navn, &valg) != errSecSuccess) return avslag("Kunne ikke lese programlisten.");
    if (navn) CFRelease(navn);
    if (!liste) return avslag("En leseregel tillater alle programmer.");
    for (id tillatt in CFBridgingRelease(liste)) {
      SecTrustedApplicationRef program = (__bridge SecTrustedApplicationRef)tillatt;
      OSStatus forApp = SecTrustedApplicationValidateWithPath(program, app);
      OSStatus forNode = SecTrustedApplicationValidateWithPath(program, node);
      if (forNode == errSecSuccess) return avslag("Node er godkjent i leseregelen.");
      if (forNode != CSSMERR_CSP_VERIFY_FAILED || (forApp != errSecSuccess && forApp != CSSMERR_CSP_VERIFY_FAILED))
        return avslag("Signaturene kunne ikke sammenlignes.");
      if (forApp == errSecSuccess) appTillatt = YES;
    }
  }
  return appTillatt ? 0 : avslag("Leiv mangler i lesereglene.");
}

int main(int argc, const char *argv[]) {
  @autoreleasepool {
    if (argc != 5 || SecKeychainSetUserInteractionAllowed(false) != errSecSuccess) return avslag("Feil prøveoppsett.");
    NSString *sti = [[NSString stringWithUTF8String:argv[1]] stringByResolvingSymlinksInPath];
    NSString *mappe = sti.stringByDeletingLastPathComponent;
    NSString *rot = NSProcessInfo.processInfo.environment[@"RUNNER_TEMP"].stringByResolvingSymlinksInPath;
    if (![sti.lastPathComponent isEqualToString:@"test.keychain-db"] || ![mappe.lastPathComponent hasPrefix:@"leiv-testnokkelring-"] ||
        ![mappe.stringByDeletingLastPathComponent isEqualToString:rot]) return avslag("Stien til testnøkkelringen er ugyldig.");
    NSString *konto = [NSString stringWithUTF8String:argv[2]];
    if (konto.length != 36 || ![[NSUUID alloc] initWithUUIDString:konto]) return avslag("Ugyldig prøvekonto.");
    SecKeychainRef ring = NULL;
    if (SecKeychainOpen(sti.fileSystemRepresentation, &ring) != errSecSuccess) return avslag("Kunne ikke åpne testnøkkelringen.");
    NSDictionary *sok = @{
      (__bridge id)kSecMatchSearchList: @[CFBridgingRelease(ring)],
      (__bridge id)kSecClass: (__bridge id)kSecClassGenericPassword,
      (__bridge id)kSecAttrService: @"no.leiv.app.profilomslag",
      (__bridge id)kSecAttrAccount: konto,
      (__bridge id)kSecReturnRef: @YES,
    };
    CFTypeRef post = NULL;
    if (SecItemCopyMatching((__bridge CFDictionaryRef)sok, &post) != errSecSuccess || !post) return avslag("Fant ikke prøveposten.");
    SecAccessRef tilgang = NULL;
    OSStatus status = SecKeychainItemCopyAccess((SecKeychainItemRef)post, &tilgang);
    CFRelease(post);
    if (status != errSecSuccess || !tilgang) return avslag("Kunne ikke lese tilgangsreglene.");
    int resultat = sjekkListe(tilgang, argv[3], argv[4]);
    CFRelease(tilgang);
    return resultat;
  }
}
