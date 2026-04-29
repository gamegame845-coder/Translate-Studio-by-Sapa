Set shell = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")

root = fso.GetParentFolderName(WScript.ScriptFullName)
command = "cmd /c cd /d """ & root & """ && node server.js >> server.out.log 2>> server.err.log"

shell.Run command, 0, False
