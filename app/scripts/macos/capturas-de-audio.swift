// Imprime os PIDs com entrada de áudio ativa no Core Audio (o que acende o ponto laranja do macOS).
// Precisa do macOS 14.2 ou mais novo. Usado por validar-ditado-macos.cjs.
import CoreAudio
import Foundation

func endereco(_ seletor: AudioObjectPropertySelector) -> AudioObjectPropertyAddress {
    AudioObjectPropertyAddress(mSelector: seletor, mScope: kAudioObjectPropertyScopeGlobal, mElement: kAudioObjectPropertyElementMain)
}

func ler<T>(_ objeto: AudioObjectID, _ seletor: AudioObjectPropertySelector, _ valor: inout T) -> Bool {
    var onde = endereco(seletor)
    var tamanho = UInt32(MemoryLayout<T>.size)
    return AudioObjectGetPropertyData(objeto, &onde, 0, nil, &tamanho, &valor) == noErr
}

let sistema = AudioObjectID(kAudioObjectSystemObject)
var lista = endereco(kAudioHardwarePropertyProcessObjectList)
var tamanho: UInt32 = 0
guard AudioObjectGetPropertyDataSize(sistema, &lista, 0, nil, &tamanho) == noErr else { exit(1) }
var processos = [AudioObjectID](repeating: 0, count: Int(tamanho) / MemoryLayout<AudioObjectID>.size)
guard AudioObjectGetPropertyData(sistema, &lista, 0, nil, &tamanho, &processos) == noErr else { exit(1) }

for processo in processos {
    var ativo: UInt32 = 0
    var pid: pid_t = 0
    if ler(processo, kAudioProcessPropertyIsRunningInput, &ativo), ativo != 0, ler(processo, kAudioProcessPropertyPID, &pid) {
        print(pid)
    }
}
