import { editorial } from '@/ui/tokens/color';
import { View } from 'react-native';

// Small native shapes keep the eyes, smile and two laughter marks clear at pin size.
export function ComedyMark({ tier, size }: { tier: number; size: number }) {
  const [line, light, deep] = editorial.comedy[tier] ?? editorial.comedy[1];
  const u = size / 100;
  const stroke = Math.max(0.75, u * 2);
  return (
    <View accessible={false} style={{ width: size, height: size }}>
      {[-1, 1].map((side) => (
        <View
          key={side}
          style={{
            position: 'absolute',
            left: (side < 0 ? 3 : 82) * u,
            top: 21 * u,
            width: 15 * u,
            height: stroke * 1.5,
            borderRadius: 2,
            backgroundColor: line,
            transform: [{ rotate: side < 0 ? '33deg' : '-33deg' }],
          }}
        />
      ))}
      {[
        [26, 26, 26],
        [38, 11, 30],
        [54, 23, 28],
        [18, 32, 26],
        [39, 29, 31],
        [60, 36, 19],
      ].map(([x = 0, y = 0, d = 0], i) => (
        <View
          key={i}
          style={{
            position: 'absolute',
            left: x * u,
            top: y * u,
            width: d * u,
            height: d * u,
            borderRadius: (d * u) / 2,
            backgroundColor: light,
            borderColor: line,
            borderWidth: stroke,
          }}
        />
      ))}
      <View
        style={{
          position: 'absolute',
          top: 43 * u,
          left: 20 * u,
          width: 60 * u,
          height: 49 * u,
          backgroundColor: deep,
          borderColor: line,
          borderWidth: stroke,
          borderBottomLeftRadius: 14 * u,
          borderBottomRightRadius: 14 * u,
          overflow: 'hidden',
        }}
      >
        {[5, 40].map((x) => (
          <View
            key={x}
            style={{
              position: 'absolute',
              left: x * u,
              width: 10 * u,
              height: 48 * u,
              backgroundColor: light,
            }}
          />
        ))}
        {[12, 33].map((x) => (
          <View
            key={x}
            style={{
              position: 'absolute',
              top: 12 * u,
              left: x * u,
              width: 11 * u,
              height: 7 * u,
              borderTopLeftRadius: 8 * u,
              borderTopRightRadius: 8 * u,
              borderWidth: stroke * 1.4,
              borderBottomWidth: 0,
              borderColor: line,
            }}
          />
        ))}
        <View
          style={{
            position: 'absolute',
            left: 18 * u,
            top: 23 * u,
            width: 20 * u,
            height: 14 * u,
            backgroundColor: line,
            borderBottomLeftRadius: 11 * u,
            borderBottomRightRadius: 11 * u,
            overflow: 'hidden',
          }}
        >
          <View
            style={{
              backgroundColor: light,
              borderRadius: 7 * u,
              top: 8 * u,
              left: 3 * u,
              width: 14 * u,
              height: 10 * u,
            }}
          />
        </View>
      </View>
      <View
        style={{
          position: 'absolute',
          top: 38 * u,
          left: 16 * u,
          width: 68 * u,
          height: 10 * u,
          borderRadius: 5 * u,
          backgroundColor: light,
          borderColor: line,
          borderWidth: stroke,
        }}
      />
    </View>
  );
}
