#import <Foundation/Foundation.h>
NS_ASSUME_NONNULL_BEGIN
void loadPage(NSURL *url, void (^send)(NSDictionary<NSString *, id> *));
void sendResponse(NSDictionary<NSString *, id> *message);
void resizePage(double width, double height);
BOOL capturePage(NSString *path);
NSString *evaluatePage(NSString *expression);
NS_ASSUME_NONNULL_END
