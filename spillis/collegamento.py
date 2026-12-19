# © 2026 Emmanuel Surace (Garadron). Uso gratuito non commerciale: vedi LICENSE e LICENZA.md.
"""Makes Spillis.lnk (project folder, Start menu, Desktop) with Spillis' own icon and AppUserModel.ID
(the method of Regia's collegamento.py, Regola Mondiale of 13-14 November 2026).

    python -I spillis\\collegamento.py
"""
import ctypes
import ctypes.wintypes as wt
import os
import sys

import pythoncom
from win32com.propsys import propsys, pscon
from win32com.shell import shell

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
AUMID = 'Garadron.Spillis'


def crea(lnk, target, args, icona, descrizione):
    link = pythoncom.CoCreateInstance(shell.CLSID_ShellLink, None, pythoncom.CLSCTX_INPROC_SERVER, shell.IID_IShellLink)
    link.SetPath(target)
    link.SetArguments(args)
    link.SetWorkingDirectory(ROOT)
    link.SetIconLocation(icona, 0)
    link.SetDescription(descrizione)
    store = link.QueryInterface(propsys.IID_IPropertyStore)
    store.SetValue(pscon.PKEY_AppUserModel_ID, propsys.PROPVARIANTType(AUMID))
    store.Commit()
    link.QueryInterface(pythoncom.IID_IPersistFile).Save(lnk, 0)


def destinazioni():
    buf = ctypes.create_unicode_buffer(wt.MAX_PATH)
    ctypes.windll.shell32.SHGetFolderPathW(None, 0x0010, None, 0, buf)  # the Desktop, also when it is on OneDrive
    start = os.path.join(os.environ['APPDATA'], 'Microsoft', 'Windows', 'Start Menu', 'Programs')
    return [os.path.join(ROOT, 'Spillis.lnk'), os.path.join(start, 'Spillis.lnk'), os.path.join(buf.value, 'Spillis.lnk')]


def main():
    pyw = os.path.join(os.path.dirname(sys.executable), 'pythonw.exe')
    for lnk in destinazioni():
        crea(lnk, pyw, f'-I "{os.path.join(ROOT, "spillis", "server.py")}"', os.path.join(ROOT, 'spillis.ico'),
             'Spillis: doppia e canta sopra i video, a più tracce')
        print(lnk)


if __name__ == '__main__':
    main()
