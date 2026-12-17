"""May this process send Apple Events to <bundle id> without a prompt? Never asks.
prints: granted / would_prompt / denied / not_running / <code>"""
import ctypes, sys
CS = ctypes.CDLL("/System/Library/Frameworks/CoreServices.framework/CoreServices")
class AEDesc(ctypes.Structure):
    _fields_ = [("descriptorType", ctypes.c_uint32), ("dataHandle", ctypes.c_void_p)]
def fcc(s): return int.from_bytes(s.encode(), "big")
bid = sys.argv[1].encode()
d = AEDesc()
CS.AECreateDesc(fcc("bund"), bid, len(bid), ctypes.byref(d))
CS.AEDeterminePermissionToAutomateTarget.restype = ctypes.c_int32
r = CS.AEDeterminePermissionToAutomateTarget(ctypes.byref(d), fcc("****"), fcc("****"), ctypes.c_bool(False))
CS.AEDisposeDesc(ctypes.byref(d))
print({0: "granted", -1744: "would_prompt", -1743: "denied", -600: "not_running"}.get(r, str(r)))
