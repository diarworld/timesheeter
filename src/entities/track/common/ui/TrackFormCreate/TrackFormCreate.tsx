import { AutoCompleteProps, Button } from 'antd';
import { useMessage } from 'entities/locale/lib/hooks';
import { Message } from 'entities/locale/ui/Message';
import { TTrackInputCreate } from 'entities/track/common/model/types';
import { getYandexIssueLifecycle } from 'entities/issue/yandex/lib/get-yandex-issue-lifecycle';
import { yandexIssueApi } from 'entities/issue/yandex/model/yandex-api';
import React, { FC, ReactNode, useState } from 'react';
import { Field, FieldInputProps, Form } from 'react-final-form';

import { DateInputField } from 'features/form/ui/DateInputField';
import { InputField } from 'features/form/ui/InputField';
import { TextareaField } from 'features/form/ui/TextareaFeild';
import { FieldItem } from 'features/form/ui/FieldItem';
import { useFilters } from 'features/filters/lib/useFilters';
import { validateHumanReadableDuration } from 'entities/track/common/lib/validate-human-readable-duration';
import { validateTrackStart } from 'entities/track/common/lib/validate-track-start';
import { getLifecycleMessageValues } from 'entities/track/common/lib/lifecycle-message-values';
import { isYandexTrackerCfg, TTrackerConfig } from 'entities/tracker/model/types';
import { TTrackFormCreateFields } from 'entities/track/common/ui/TrackFormCreate/types';
import { IIssueTracksProps } from 'entities/track/common/ui/IssueTracks/IssueTracks';
import styles from './TrackFormCreate.module.scss';

type TProps = {
  tracker: TTrackerConfig;
  initialValues: TTrackInputCreate;
  isTrackCreateLoading: boolean;
  createTrack(form: TTrackFormCreateFields): void;
  renderIssueTracksConnected(props: Pick<IIssueTracksProps, 'issueKey' | 'date' | 'className'>): ReactNode;
  renderIssuesSearchConnected(
    props: AutoCompleteProps<string> &
      FieldInputProps<string> & { tracker: TTrackerConfig; maxItems?: number; perPage?: number },
  ): ReactNode;
};

export const TrackFormCreate: FC<TProps> = ({
  initialValues,
  tracker,
  createTrack,
  isTrackCreateLoading,
  renderIssueTracksConnected,
  renderIssuesSearchConnected,
}) => {
  const message = useMessage();
  const [selectedIssueKey, setSelectedIssueKey] = useState<string | undefined>(initialValues?.issueKey);
  const { utcOffsetInMinutes } = useFilters();

  const { data: yandexIssue } = yandexIssueApi.useGetYandexIssueQuery(
    { issueIdOrKey: selectedIssueKey!, tracker },
    { skip: !selectedIssueKey || !isYandexTrackerCfg(tracker) },
  );
  const lifecycle = yandexIssue ? getYandexIssueLifecycle(yandexIssue) : undefined;

  const validate = (fields: TTrackFormCreateFields) => ({
    duration: validateHumanReadableDuration(fields.duration) ? undefined : message('form.invalid.format'),
    issueKey: fields.issueKey ? undefined : message('form.invalid.empty'),
    start: lifecycle
      ? (() => {
          const result = validateTrackStart({ start: fields.start, lifecycle, utcOffsetInMinutes });
          return result.ok
            ? undefined
            : message(
                result.code === 'before-creation'
                  ? 'track.validation.beforeIssueCreation'
                  : 'track.validation.afterIssueClosure',
                getLifecycleMessageValues(lifecycle, utcOffsetInMinutes),
              );
        })()
      : undefined,
  });

  return (
    <Form initialValues={initialValues} onSubmit={createTrack} validate={validate}>
      {({ handleSubmit, invalid, form }) => (
        <>
          <form onSubmit={handleSubmit} className={styles.form}>
            <Field<string> name="issueKey">
              {({ input: fieldInput, meta }) => {
                const error = meta.dirty ? meta.error || meta.submitError : undefined;
                return (
                  <FieldItem label={message('issue.issueKey.title')} error={error}>
                    {renderIssuesSearchConnected({
                      ...fieldInput,
                      onChange: (value) => {
                        fieldInput.onChange(value);
                        setSelectedIssueKey(value || undefined);
                      },
                      tracker,
                      status: error ? ('error' as const) : undefined,
                      placeholder: message('issue.issueKey.placeholder'),
                      maxItems: 40,
                      perPage: 40,
                    })}
                  </FieldItem>
                );
              }}
            </Field>
            <DateInputField
              name="start"
              showTime
              label={message('track.start.title')}
              placeholder={message('track.start.placeholder')}
            />
            <InputField
              name="duration"
              displayError="onlyDirty"
              displayErrorStatus="onlyDirty"
              label={message('track.duration.title')}
              placeholder={message('track.duration.placeholder')}
            />
            <TextareaField
              name="comment"
              label={message('track.comment.title')}
              placeholder={message('track.comment.placeholder')}
            />
            <div>
              <Button
                disabled={isTrackCreateLoading || invalid}
                type="primary"
                htmlType="submit"
                loading={isTrackCreateLoading}
              >
                <Message id="share.create.action" />
              </Button>
            </div>
          </form>
          {renderIssueTracksConnected({
            className: styles.tracks,
            issueKey: form.getFieldState('issueKey')?.value,
            date: form.getFieldState('start')?.value,
          })}
        </>
      )}
    </Form>
  );
};
