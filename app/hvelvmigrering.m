// Engangsflytting av en tidligere Leiv-nøkkel. Bare den signerte hovedappen kan starte flyttingen.
#import <Foundation/Foundation.h>
#import <Security/Security.h>
#include <sys/stat.h>
#include <unistd.h>

static BOOL rettForelder(void) {
  pid_t forelder = getppid();
  SecCodeRef egen = NULL, annen = NULL;
  SecStaticCodeRef statisk = NULL;
  SecRequirementRef krav = NULL;
  CFDictionaryRef info = NULL;
  BOOL ok = NO;
  if (forelder <= 1 || SecCodeCopySelf(kSecCSDefaultFlags, &egen) != errSecSuccess) goto ferdig;
  if (SecCodeCopyStaticCode(egen, kSecCSDefaultFlags, &statisk) != errSecSuccess) goto ferdig;
  if (SecCodeCopySigningInformation(statisk, kSecCSSigningInformation, &info) != errSecSuccess) goto ferdig;
  {
    NSString *team = ((__bridge NSDictionary *)info)[(__bridge NSString *)kSecCodeInfoTeamIdentifier];
    if (![team isKindOfClass:NSString.class] || team.length != 10 ||
        [team rangeOfCharacterFromSet:[[NSCharacterSet characterSetWithCharactersInString:@"ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789"] invertedSet]].location != NSNotFound) goto ferdig;
    NSString *tekst = [NSString stringWithFormat:@"anchor apple generic and identifier \"no.leiv.app\" and certificate leaf[subject.OU] = \"%@\"", team];
    if (SecRequirementCreateWithString((__bridge CFStringRef)tekst, kSecCSDefaultFlags, &krav) != errSecSuccess) goto ferdig;
    NSDictionary *attributter = @{(__bridge NSString *)kSecGuestAttributePid: @(forelder)};
    if (SecCodeCopyGuestWithAttributes(NULL, (__bridge CFDictionaryRef)attributter, kSecCSDefaultFlags, &annen) != errSecSuccess) goto ferdig;
    ok = SecCodeCheckValidity(annen, kSecCSDefaultFlags, krav) == errSecSuccess && getppid() == forelder;
  }
ferdig:
  if (krav) CFRelease(krav);
  if (annen) CFRelease(annen);
  if (info) CFRelease(info);
  if (statisk) CFRelease(statisk);
  if (egen) CFRelease(egen);
  return ok;
}

int main(int argc, const char *argv[]) {
  @autoreleasepool {
    struct stat ut;
    if (argc != 3 || fstat(STDOUT_FILENO, &ut) != 0 || !(S_ISFIFO(ut.st_mode) || S_ISSOCK(ut.st_mode)) || !rettForelder()) return 1;
    BOOL les = strcmp(argv[1], "les") == 0;
    if (!les && strcmp(argv[1], "slett") != 0) return 1;
    NSString *idtekst = [NSString stringWithUTF8String:argv[2]];
    if (!idtekst || ![[NSUUID alloc] initWithUUIDString:idtekst] || strlen(argv[2]) != 36) return 1;
    if (SecKeychainSetUserInteractionAllowed(false) != errSecSuccess) return 1;
    const char tjeneste[] = "no.leiv.app.nokkelhvelv";
    UInt32 lengde = 0;
    void *data = NULL;
    SecKeychainItemRef post = NULL;
    OSStatus status = SecKeychainFindGenericPassword(NULL, sizeof(tjeneste) - 1, tjeneste, 36, argv[2],
                                                    les ? &lengde : NULL, les ? &data : NULL, &post);
    if (!les && status == errSecItemNotFound) return 0;
    if (status != errSecSuccess) return 1;
    BOOL ok = les ? lengde == 32 && write(STDOUT_FILENO, data, lengde) == lengde
                  : SecKeychainItemDelete(post) == errSecSuccess;
    if (data) { memset_s(data, lengde, 0, lengde); SecKeychainItemFreeContent(NULL, data); }
    if (post) CFRelease(post);
    return ok ? 0 : 1;
  }
}
