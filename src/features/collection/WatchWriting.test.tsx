import { fireEvent } from '@testing-library/react-native';
import { renderWithProviders } from '@/test-utils/render';
import { WatchWriting } from './WatchWriting';

it('pairs a one-line spoiler toggle with Save without losing the flag', async () => {
  const save = jest.fn();
  const view = await renderWithProviders(
    <WatchWriting note="A classic." visibility="public" spoilers={false} start onSave={save} />,
  );
  expect(view.getByTestId('writing-actions')).toHaveStyle({
    flexDirection: 'row',
    flexWrap: 'wrap',
  });
  expect(view.getByText('Spoilers')).toHaveProp('numberOfLines', 1);
  expect(view.getByText('Save review')).toHaveProp('numberOfLines', 1);
  await fireEvent.press(view.getByLabelText('Contains spoilers'));
  await fireEvent.press(view.getByText('Save review'));
  expect(save).toHaveBeenCalledWith({
    note: 'A classic.',
    visibility: 'public',
    spoilers: true,
  });
});
